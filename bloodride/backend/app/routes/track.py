"""The patient's private tracking page and its live updates. Owner: see docs/packages.json

The trigger trg_notify_live_board sends NOTIFY live_board '<request_id>' whenever an alert or
the request changes. LiveBoardBroadcaster maintains a single LISTEN connection and fans out
events to open SSE streams without opening one DB connection per viewer.
"""
import asyncio
import hashlib
import math

import psycopg
from fastapi import APIRouter, HTTPException, Request

from .. import db, events, payments
from ..config import (ALERT_RADII_KM, APPROVAL_MINUTES, ESCALATION_WIDEN_MINUTES, FRONTEND_URL)
from ..route import haversine_metres

router = APIRouter(prefix="/api/track")


def _cloak_route(
    route: dict | None,
    mission_id: int,
    home_lat: float | None,
    home_lng: float | None,
) -> dict | None:
    """Strip every route vertex inside a deterministic offset 600 m privacy zone AND within 250 m of home."""
    if not route or home_lat is None or home_lng is None:
        return route
    coords = route.get("coordinates")
    if not isinstance(coords, list) or len(coords) < 2:
        return None
    digest = hashlib.sha256(f"br-privacy-{mission_id}-{home_lat:.6f}-{home_lng:.6f}".encode()).digest()
    angle = (int.from_bytes(digest[:4], "big") / 2**32) * 2.0 * math.pi
    offset_m = 80.0 + (int.from_bytes(digest[4:8], "big") / 2**32) * 140.0
    zone_lat = home_lat + (offset_m * math.cos(angle)) / 111_320.0
    cos_lat = max(0.2, math.cos(math.radians(home_lat)))
    zone_lng = home_lng + (offset_m * math.sin(angle)) / (111_320.0 * cos_lat)
    kept = [
        pt for pt in coords
        if isinstance(pt, (list, tuple)) and len(pt) >= 2
        and haversine_metres(pt[1], pt[0], home_lat, home_lng) >= 250.0
        and haversine_metres(pt[1], pt[0], zone_lat, zone_lng) >= 600.0
    ]
    if len(kept) < 2:
        return None
    return {**route, "coordinates": kept}


async def snapshot(conn, token: str) -> dict | None:
    cur = await conn.execute("SELECT * FROM v_request_progress WHERE tracking_token = %s", (token,))
    board = await cur.fetchone()
    if not board:
        return None
    rcur = await conn.execute(
        """SELECT component, request_mode, fulfilled_from_stock_at, needs_fare_help
             FROM blood_request WHERE request_id = %s""",
        (board["request_id"],))
    rmeta = await rcur.fetchone()
    if rmeta:
        board.update(rmeta)
    cur = await conn.execute(
        """SELECT m.mission_id,
                  split_part(btrim(u.full_name), ' ', 1) AS donor,
                  a.distance_km, m.status AS mission_status,
                  m.travel_mode, m.fare_payer, m.car_booked_at, m.voucher_approved_at, m.voucher_max_bdt,
                  split_part(btrim(r2.full_name), ' ', 1) AS rider,
                  rd.plate_no AS rider_plate,
                  m.pickup_code IS NOT NULL AS codes_ready,
                  CASE WHEN rd.location_at > now() - interval '5 minutes'
                       THEN round(ST_Y(rd.last_location::geometry)::numeric, 5) END AS rider_lat,
                  CASE WHEN rd.location_at > now() - interval '5 minutes'
                       THEN round(ST_X(rd.last_location::geometry)::numeric, 5) END AS rider_lng,
                  rd.location_at AS rider_seen_at,
                  (SELECT t.route_geojson FROM trip t WHERE t.mission_id = m.mission_id AND t.leg_no = 1) AS route,
                  (SELECT t.route_minutes FROM trip t WHERE t.mission_id = m.mission_id AND t.leg_no = 1) AS route_minutes,
                  ST_Y(d.home_location::geometry) AS _home_lat,
                  ST_X(d.home_location::geometry) AS _home_lng,
                  coalesce((SELECT sum(t.quoted_fare_bdt)::int FROM trip t WHERE t.mission_id = m.mission_id),
                           (SELECT min_fare_bdt FROM fare_rate ORDER BY effective_from DESC LIMIT 1), 80) AS fare_bdt,
                  rp.status AS payment_status, rp.method AS payment_method, rp.trx_id, rp.provider AS payment_provider,
                  round(ST_Y(h.location::geometry)::numeric, 5) AS hospital_lat,
                  round(ST_X(h.location::geometry)::numeric, 5) AS hospital_lng
             FROM mission m
             JOIN donor d ON d.user_id = m.donor_id
             LEFT JOIN rider rd ON rd.user_id = m.rider_id
             LEFT JOIN app_user r2 ON r2.user_id = rd.user_id
             LEFT JOIN ride_payment rp ON rp.mission_id = m.mission_id
             JOIN hospital h ON h.hospital_id = (SELECT hospital_id FROM blood_request
                                                  WHERE request_id = m.request_id)
             JOIN donor_alert a USING (request_id, donor_id)
             JOIN app_user u ON u.user_id = m.donor_id
            WHERE m.request_id = %s
              AND m.status NOT IN ('cancelled', 'failed_screening')
              AND NOT m.return_eligible
            ORDER BY m.created_at""", (board["request_id"],))
    donors_rows = await cur.fetchall()
    for drow in donors_rows:
        hlat = drow.pop("_home_lat", None)
        hlng = drow.pop("_home_lng", None)
        drow["route"] = _cloak_route(drow.get("route"), drow["mission_id"], hlat, hlng)
    board["donors"] = donors_rows
    # "Not today" at the counter marks the alert declined, but that donor said yes and came:
    # they are not one of the people who "can't".
    cur = await conn.execute(
        """SELECT count(DISTINCT m.donor_id)::int AS n
             FROM mission m
             JOIN donor_alert a USING (request_id, donor_id)
             JOIN mission_event e USING (mission_id)
            WHERE m.request_id = %s AND a.response = 'declined' AND e.from_status = 'at_hospital'
              AND e.to_status IN ('cancelled', 'failed_screening')""", (board["request_id"],))
    board["declined"] -= (await cur.fetchone())["n"]
    board.pop("tracking_token")
    board["max_rounds"] = len(ALERT_RADII_KM)
    board["radius_km"] = ALERT_RADII_KM[max(0, min(board["rounds"], len(ALERT_RADII_KM)) - 1)]
    board["wave_minutes"] = ESCALATION_WIDEN_MINUTES
    board["approval_minutes"] = APPROVAL_MINUTES.get(board["urgency"], 15)
    # No phone number and no "show numbers" state: masked contact only (docs/DECISIONS.md, 1 Dec).
    return db.json_safe(board)         # timestamps and numerics as text


@router.get("/{token}")
async def track(token: str):
    async with db.pool.connection() as conn:
        board = await snapshot(conn, token)
    if not board:
        raise HTTPException(404, {"error": "not_found", "message": "No request with this link"})
    return board


@router.get("/{token}/messages")
async def messages(token: str):
    """The masked thread for this request: what was said, never whose number it is."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT m.message_id, m.from_role, m.full_name, m.body, m.created_at
                 FROM v_request_messages m
                 JOIN blood_request r USING (request_id)
                WHERE r.tracking_token = %s
                ORDER BY m.created_at""", (token,))
        return db.json_safe(await cur.fetchall())


@router.post("/{token}/messages", status_code=201)
async def send_message(token: str, body: dict):
    """The family writes to the donor. Nothing here can reveal either side's number."""
    text = (body.get("body") or "").strip()
    if not 1 <= len(text) <= 500:
        raise HTTPException(422, {"error": "bad_message", "message": "Write between 1 and 500 characters"})
    async with db.tx() as conn:
        cur = await conn.execute(
            "SELECT request_id, requester_id FROM blood_request WHERE tracking_token = %s", (token,))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(404, {"error": "not_found", "message": "No request with this link"})
        try:
            await conn.execute("CALL send_message(%s::int, %s::int, %s)",
                               (row["request_id"], row["requester_id"], text))
        except HTTPException:
            raise
        except psycopg.Error as exc:
            if exc.sqlstate == "BR045":
                raise HTTPException(422, {"error": "phone_in_message",
                                          "message": "Phone numbers cannot be shared in masked chat"}) from exc
            if exc.sqlstate == "BR025":
                raise HTTPException(403, {"error": "not_on_request",
                                          "message": "You are not part of this request"}) from exc
            raise HTTPException(409, {"error": "closed", "message": "This request is closed"}) from exc
    return {"sent": True}


@router.get("/{token}/events")
async def track_events(token: str, request: Request):
    async with db.pool.connection() as conn:
        first = await snapshot(conn, token)
    if not first:
        raise HTTPException(404, {"error": "not_found", "message": "No request with this link"})
    request_id = str(first["request_id"])

    async def load_next() -> tuple[dict | None, bool]:
        async with db.pool.connection() as conn:
            board = await snapshot(conn, token)
        return board, False

    return events.sse_stream(request, request_id, first, load_next)


@router.post("/{token}/call-me", status_code=201)
async def ask_for_call(token: str, body: dict | None = None):
    """The family presses once; the ops desk gets both numbers and a task."""
    note = (body or {}).get("note")
    async with db.tx() as conn:
        cur = await conn.execute(
            "SELECT request_id, requester_id FROM blood_request WHERE tracking_token = %s", (token,))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(404, {"error": "not_found", "message": "No request with this link"})
        await conn.execute("CALL request_call(%s::int, %s::int, %s, NULL)",
                           (row["request_id"], row["requester_id"], note))
    return {"asked": True, "message": "Our team has your number and will call you shortly"}


@router.post("/{token}/report", status_code=201)
async def report_donor(token: str, body: dict):
    """The family reports the donor who took their request. Two independent families reporting the
    same account blocks it, exactly as it does in the other direction."""
    reason = (body.get("reason") or "other").strip()
    mission_id = body.get("mission_id")
    async with db.tx() as conn:
        cur = await conn.execute(
            "SELECT request_id, requester_id FROM blood_request WHERE tracking_token = %s", (token,))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(404, {"error": "not_found", "message": "No request with this link"})
        if mission_id is not None:
            cur = await conn.execute(
                "SELECT donor_id FROM mission WHERE mission_id = %s AND request_id = %s",
                (int(mission_id), row["request_id"]))
        else:
            cur = await conn.execute(
                """SELECT donor_id FROM donor_alert
                    WHERE request_id = %s AND response IN ('accepted', 'backup')
                    ORDER BY (response = 'accepted') DESC, responded_at DESC NULLS LAST, donor_id ASC
                    LIMIT 1""",
                (row["request_id"],))
        donor = await cur.fetchone()
        if not donor:
            raise HTTPException(409, {"error": "no_donor_yet",
                                      "message": "Nobody has taken this request yet"})
        try:
            cur = await conn.execute("CALL report_user(%s::int, %s::int, %s::int, %s, NULL, NULL)",
                                     (row["request_id"], row["requester_id"], donor["donor_id"], reason))
            out = await cur.fetchone()
        except Exception as exc:                              # noqa: BLE001 - mapped below
            raise HTTPException(422, {"error": "bad_report", "message": "Pick a reason"}) from exc
    return {"recorded": True, "reports": out["p_reports"]}


@router.post("/{token}/request-fare-help")
async def request_fare_help(token: str):
    """Family asks the BloodRide team / campus fund to help cover the rider fare."""
    async with db.tx() as conn:
        cur = await conn.execute(
            """UPDATE blood_request
                  SET needs_fare_help = true
                WHERE tracking_token = %s
               RETURNING request_id, needs_fare_help""",
            (token,),
        )
        row = await cur.fetchone()
        if not row:
            raise HTTPException(404, {"error": "not_found", "message": "No request with this link"})
        await conn.execute("SELECT pg_notify('live_board', %s)", (str(row["request_id"]),))
    return {"request_id": row["request_id"], "needs_fare_help": bool(row["needs_fare_help"])}


@router.post("/{token}/pay", status_code=201)
async def start_payment(token: str, body: dict):
    """Family initiates payment for a mission's rider fare (bKash / Card / Nagad / Campus Charity Fund).
    Uses PAYMENT_PROVIDER=sandbox by default, or live SSLCommerz/bKash once keys are set in .env."""
    method = (body.get("method") or "bkash").strip().lower()
    if method not in ("bkash", "card", "nagad", "charity_fund"):
        raise HTTPException(422, {"error": "bad_method", "message": "Choose bKash, Card, Nagad, or Campus Charity Fund"})

    async with db.tx() as conn:
        cur = await conn.execute(
            """SELECT r.request_id, r.requester_id, r.needs_fare_help, u.full_name, u.phone,
                      m.mission_id, m.fare_payer
                 FROM blood_request r
                 JOIN app_user u ON u.user_id = r.requester_id
                 JOIN mission m ON m.request_id = r.request_id
                WHERE r.tracking_token = %s
                  AND m.status NOT IN ('cancelled', 'failed_screening')
                  AND (%s::int IS NULL OR m.mission_id = %s::int)
                ORDER BY m.created_at LIMIT 1""",
            (token, body.get("mission_id"), body.get("mission_id")))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(404, {"error": "no_mission", "message": "No active donor mission found for this request"})

        mission_id = row["mission_id"]

        if method == "charity_fund":
            if not row["needs_fare_help"]:
                raise HTTPException(409, {"error": "fare_help_not_requested",
                                          "message": "Ask for fare help first before using the charity fund"})
            min_fare = await db.min_charity_fare_bdt(conn)
            fcur = await conn.execute(
                "SELECT fund_id, name FROM charity_fund WHERE balance_bdt >= %s ORDER BY balance_bdt DESC LIMIT 1",
                (min_fare,))
            fund = await fcur.fetchone()
            if not fund:
                raise HTTPException(409, {"error": "no_charity_fund", "message": "No campus charity fund has balance right now"})
            try:
                scur = await conn.execute(
                    "CALL sponsor_mission_fare(%s::int, %s::int, %s::int, NULL, NULL)",
                    (mission_id, fund["fund_id"], row["requester_id"]))
                sres = await scur.fetchone()
            except psycopg.Error as exc:
                if exc.sqlstate == "BR042":
                    raise HTTPException(409, {"error": "already_sponsored", "message": "This ride is already covered"}) from exc
                if exc.sqlstate == "BR053":
                    raise HTTPException(409, {"error": "fare_help_not_requested",
                                              "message": "Ask for fare help first before using the charity fund"}) from exc
                raise
            ref = payments.make_gateway_ref(mission_id)
            await conn.execute(
                """INSERT INTO ride_payment (mission_id, amount_bdt, provider, method, status, gateway_ref, trx_id, paid_at)
                   VALUES (%s, %s, 'charity_fund', 'charity_fund', 'paid', %s, %s, now())
                   ON CONFLICT (mission_id) DO UPDATE
                     SET status = 'paid', provider = 'charity_fund', method = 'charity_fund',
                         trx_id = EXCLUDED.trx_id, paid_at = now()""",
                (mission_id, sres["p_amount_bdt"], ref, f"FUND-{fund['fund_id']}"))
            await conn.execute("SELECT pg_notify('live_board', %s)", (str(row["request_id"]),))
            return {
                "provider": "charity_fund",
                "status": "paid",
                "amount_bdt": sres["p_amount_bdt"],
                "fund": fund["name"],
                "gateway_ref": ref,
            }

        provider = payments.active_provider()
        ref = payments.make_gateway_ref(mission_id)
        try:
            pcur = await conn.execute(
                "CALL init_ride_payment(%s::int, %s, %s, %s, NULL, NULL)",
                (mission_id, provider, method, ref))
            pres = await pcur.fetchone()
        except psycopg.Error as exc:
            if exc.sqlstate == "BR044":
                raise HTTPException(409, {"error": "already_paid", "message": "This ride fare is already paid"}) from exc
            raise

    callback_url = f"{FRONTEND_URL}/api/payments/webhook"
    try:
        return await asyncio.to_thread(
            payments.start_checkout,
            mission_id=mission_id,
            amount_bdt=pres["p_amount_bdt"],
            method=method,
            gateway_ref=ref,
            callback_url=callback_url,
            customer_name=row["full_name"],
            customer_phone=row["phone"],
        )
    except RuntimeError as exc:
        raise HTTPException(503, {"error": "payment_provider_unavailable",
                                  "message": str(exc)}) from exc
    except Exception as exc:                       # network error talking to the gateway
        raise HTTPException(503, {"error": "payment_gateway_unavailable",
                                  "message": "The payment gateway could not be reached. Try again."}) from exc
