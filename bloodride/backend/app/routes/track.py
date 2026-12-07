"""The patient's private tracking page and its live updates. Owner: see docs/packages.json

The trigger trg_notify_live_board sends NOTIFY live_board '<request_id>' whenever an alert or
the request changes. Each open page holds a server-sent-events stream; this endpoint LISTENs and
pushes a fresh snapshot of v_request_progress when its request id comes through.
"""
import asyncio
import json

import psycopg
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from psycopg.rows import dict_row

from .. import db, payments
from ..config import ALERT_RADII_KM, APPROVAL_MINUTES, DATABASE_URL, FRONTEND_URL, WAVE_MINUTES

router = APIRouter(prefix="/api/track")


async def snapshot(conn, token: str) -> dict | None:
    cur = await conn.execute("SELECT * FROM v_request_progress WHERE tracking_token = %s", (token,))
    board = await cur.fetchone()
    if not board:
        return None
    cur = await conn.execute(
        """SELECT m.mission_id, u.full_name AS donor, a.distance_km, m.status AS mission_status,
                  m.travel_mode, m.fare_payer,
                  r2.full_name AS rider, rd.plate_no AS rider_plate,
                  m.pickup_code IS NOT NULL AS codes_ready,
                  CASE WHEN rd.location_at > now() - interval '5 minutes'
                       THEN round(ST_Y(rd.last_location::geometry)::numeric, 5) END AS rider_lat,
                  CASE WHEN rd.location_at > now() - interval '5 minutes'
                       THEN round(ST_X(rd.last_location::geometry)::numeric, 5) END AS rider_lng,
                  rd.location_at AS rider_seen_at,
                  (SELECT t.route_geojson FROM trip t WHERE t.mission_id = m.mission_id AND t.leg_no = 1) AS route,
                  (SELECT t.route_minutes FROM trip t WHERE t.mission_id = m.mission_id AND t.leg_no = 1) AS route_minutes,
                  coalesce((SELECT sum(t.quoted_fare_bdt)::int FROM trip t WHERE t.mission_id = m.mission_id),
                           (SELECT min_fare_bdt FROM fare_rate ORDER BY effective_from DESC LIMIT 1), 80) AS fare_bdt,
                  rp.status AS payment_status, rp.method AS payment_method, rp.trx_id, rp.provider AS payment_provider,
                  round(ST_Y(h.location::geometry)::numeric, 5) AS hospital_lat,
                  round(ST_X(h.location::geometry)::numeric, 5) AS hospital_lng
             FROM mission m
             LEFT JOIN rider rd ON rd.user_id = m.rider_id
             LEFT JOIN app_user r2 ON r2.user_id = rd.user_id
             LEFT JOIN ride_payment rp ON rp.mission_id = m.mission_id
             JOIN hospital h ON h.hospital_id = (SELECT hospital_id FROM blood_request
                                                  WHERE request_id = m.request_id)
             JOIN donor_alert a USING (request_id, donor_id)
             JOIN app_user u ON u.user_id = m.donor_id
            WHERE m.request_id = %s AND m.status NOT IN ('cancelled', 'failed_screening')
            ORDER BY m.created_at""", (board["request_id"],))
    board["donors"] = await cur.fetchall()
    board.pop("tracking_token")
    board["max_rounds"] = len(ALERT_RADII_KM)
    board["radius_km"] = ALERT_RADII_KM[max(0, min(board["rounds"], len(ALERT_RADII_KM)) - 1)]
    board["wave_minutes"] = WAVE_MINUTES
    board["approval_minutes"] = APPROVAL_MINUTES.get(board["urgency"], 15)
    # No phone number and no "show numbers" state: masked contact only (docs/DECISIONS.md, 1 Dec).
    return json.loads(json.dumps(board, default=str))         # timestamps and numerics as text


@router.get("/{token}")
async def track(token: str):
    async with db.pool.connection() as conn:
        board = await snapshot(conn, token)
    if not board:
        raise HTTPException(404, {"error": "not_found", "message": "No request with this link"})
    return board


@router.get("/{token}/messages")
async def messages(token: str):
    """The masked thread for this request: what was said, never who's number it is."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT m.message_id, m.from_role, m.full_name, m.body, m.created_at
                 FROM v_request_messages m
                 JOIN blood_request r USING (request_id)
                WHERE r.tracking_token = %s
                ORDER BY m.created_at""", (token,))
        return json.loads(json.dumps(await cur.fetchall(), default=str))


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
        except psycopg.Error as exc:
            raise HTTPException(409, {"error": "closed", "message": "This request is closed"}) from exc
    return {"sent": True}


@router.get("/{token}/events")
async def track_events(token: str, request: Request):
    async with db.pool.connection() as conn:
        first = await snapshot(conn, token)
    if not first:
        raise HTTPException(404, {"error": "not_found", "message": "No request with this link"})
    request_id = str(first["request_id"])

    async def stream():
        yield f"data: {json.dumps(first)}\n\n"
        listen = await psycopg.AsyncConnection.connect(
            DATABASE_URL, autocommit=True, row_factory=dict_row, connect_timeout=5
        )
        try:
            await listen.execute("LISTEN live_board")
            while not await request.is_disconnected():
                changed = False
                async for note in listen.notifies(timeout=15):   # wake every 15 s to send a heartbeat
                    if note.payload == request_id:
                        changed = True
                        break
                if changed:
                    board = await snapshot(listen, token)
                    yield f"data: {json.dumps(board)}\n\n"
                else:
                    yield ": heartbeat\n\n"
        except asyncio.CancelledError:
            pass
        finally:
            await listen.close()

    return StreamingResponse(stream(), media_type="text/event-stream",
                             # no-transform: proxies (Next.js gzip) must not compress, or they hold the stream back
                             headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"})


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
    async with db.tx() as conn:
        cur = await conn.execute(
            "SELECT request_id, requester_id FROM blood_request WHERE tracking_token = %s", (token,))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(404, {"error": "not_found", "message": "No request with this link"})
        cur = await conn.execute(
            """SELECT donor_id FROM donor_alert
                WHERE request_id = %s AND response IN ('accepted', 'backup') LIMIT 1""",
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


@router.post("/{token}/pay", status_code=201)
async def start_payment(token: str, body: dict):
    """Family initiates payment for a mission's rider fare (bKash / Card / Nagad / Campus Charity Fund).
    Uses PAYMENT_PROVIDER=sandbox by default, or live SSLCommerz/bKash once keys are set in .env."""
    method = (body.get("method") or "bkash").strip().lower()
    if method not in ("bkash", "card", "nagad", "charity_fund"):
        raise HTTPException(422, {"error": "bad_method", "message": "Choose bKash, Card, Nagad, or Campus Charity Fund"})

    async with db.tx() as conn:
        cur = await conn.execute(
            """SELECT r.request_id, r.requester_id, u.full_name, u.phone,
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
            fcur = await conn.execute(
                "SELECT fund_id, name FROM charity_fund WHERE balance_bdt >= 80 ORDER BY balance_bdt DESC LIMIT 1")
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
    return payments.start_checkout(
        mission_id=mission_id,
        amount_bdt=pres["p_amount_bdt"],
        method=method,
        gateway_ref=ref,
        callback_url=callback_url,
        customer_name=row["full_name"],
        customer_phone=row["phone"],
    )
