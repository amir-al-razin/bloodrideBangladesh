"""What a donor sees after an alert: details, seen, Accept / Can't donate. Owner: the donor builder.
The donor is the signed-in account; the alert is addressed by request id.
"""
import psycopg
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import db, push
from ..auth import donor_user

router = APIRouter(prefix="/api/alerts")


@router.get("/{request_id}")
async def alert_details(request_id: int, user: dict = Depends(donor_user)):
    """One alert, with the journey so far, the arrival code, and the rider's last position."""
    donor_id = user["user_id"]
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT a.request_id, a.donor_id, u.full_name AS donor, a.distance_km, a.round_no,
                      a.response, a.seen_at, r.blood_group, r.bags_needed, r.urgency, r.needed_by,
                      r.status AS request_status, r.component, r.request_mode,
                      c.name AS source_circle,
                      h.name AS hospital, h.address,
                      ST_Y(h.location::geometry) AS lat, ST_X(h.location::geometry) AS lng,
                      (SELECT count(*) FROM mission m WHERE m.request_id = r.request_id
                          AND m.status NOT IN ('cancelled', 'failed_screening')) AS bags_filled,
                      mine.mission_id, mine.status AS mission_status, mine.travel_mode,
                      mine.pickup_code, mine.dropoff_code, mine.arrival_code,
                      mine.pickup_at, mine.donated_at, mine.rest_minutes,
                      mine.car_booked_at, mine.voucher_approved_at, mine.voucher_max_bdt,
                      greatest(0, ceil(extract(epoch FROM (coalesce(mine.donated_at, now())
                        + make_interval(mins => mine.rest_minutes) - now())) / 60)::int)
                        AS rest_minutes_left,
                      (SELECT t.quoted_fare_bdt FROM trip t WHERE t.mission_id = mine.mission_id
                        AND t.leg_no = 2) AS return_fare,
                      CASE WHEN rl.location_at > now() - interval '5 minutes'
                           THEN round(ST_Y(rl.last_location::geometry)::numeric, 5) END AS rider_lat,
                      CASE WHEN rl.location_at > now() - interval '5 minutes'
                           THEN round(ST_X(rl.last_location::geometry)::numeric, 5) END AS rider_lng,
                      rl.location_at AS rider_seen_at,
                      round(ST_Y(h.location::geometry)::numeric, 5) AS hospital_lat,
                      round(ST_X(h.location::geometry)::numeric, 5) AS hospital_lng,
                      (SELECT ru.full_name || ' · ' || rd.plate_no
                         FROM rider rd JOIN app_user ru ON ru.user_id = rd.user_id
                        WHERE rd.user_id = mine.rider_id) AS rider_card
                 FROM donor_alert a
                 JOIN blood_request r USING (request_id)
                 JOIN hospital h USING (hospital_id)
                 JOIN app_user u ON u.user_id = a.donor_id
                 LEFT JOIN community c ON c.community_id = r.community_id
                 LEFT JOIN mission mine ON mine.request_id = a.request_id AND mine.donor_id = a.donor_id
                LEFT JOIN rider rl ON rl.user_id = mine.rider_id
                WHERE a.request_id = %s AND a.donor_id = %s""", (request_id, donor_id))
        row = await cur.fetchone()
    if not row:
        raise HTTPException(404, {"error": "alert_not_found", "message": "This alert does not exist"})
    return row


@router.post("/{request_id}/seen")
async def mark_seen(request_id: int, user: dict = Depends(donor_user)):
    """The donor opened the alert."""
    donor_id = user["user_id"]
    async with db.tx() as conn:
        cur = await conn.execute(
            """UPDATE donor_alert SET seen_at = now()
                WHERE request_id = %s AND donor_id = %s AND seen_at IS NULL""", (request_id, donor_id))
    return {"updated": cur.rowcount}


@router.post("/{request_id}/accept")
async def accept(request_id: int, body: dict | None = None, user: dict = Depends(donor_user)):
    """I can donate. The first donor wins under a row lock; the health gate can refuse it.
    Optional body {"needs_ride": bool}; defaults to self-travel when within 3 km."""
    donor_id = user["user_id"]
    needs_ride_arg = (body or {}).get("needs_ride")
    async with db.tx() as conn:
        try:
            cur = await conn.execute("CALL accept_request(%s::int, %s::int, NULL, NULL)",
                                     (request_id, donor_id))
            res = await cur.fetchone()
        except psycopg.Error as exc:
            messages = {
                "BR020": (409, "health_not_cleared",
                          "You cannot donate today. Answer the health questions on your page, or wait for the date shown there"),
                "BR007": (409, "already_responded", "You already answered this request"),
                "BR006": (409, "request_closed", "This request is already closed"),
                "BR004": (404, "alert_not_found", "This alert is not yours"),
                "BR015": (403, "phone_blocked", "This account is blocked"),
            }
            if exc.sqlstate in messages:
                status, error, message = messages[exc.sqlstate]
                raise HTTPException(status, {"error": error, "message": message}) from exc
            raise
        if res["p_result"] == "accepted":
            if needs_ride_arg is None:
                dcur = await conn.execute(
                    "SELECT distance_km FROM donor_alert WHERE request_id = %s AND donor_id = %s",
                    (request_id, donor_id))
                drow = await dcur.fetchone()
                needs_ride = bool(drow and float(drow["distance_km"]) > 3.0)
            else:
                needs_ride = bool(needs_ride_arg)
            await conn.execute(
                "CALL set_mission_ride_preference(%s::int, %s::int, %s::boolean, NULL)",
                (res["p_mission_id"], donor_id, needs_ride))
            if needs_ride and (body or {}).get("pickup_consent"):
                plat = (body or {}).get("lat")
                plng = (body or {}).get("lng")
                if plat is not None and plng is not None and 20.5 <= float(plat) <= 26.7 and 88.0 <= float(plng) <= 92.7:
                    await conn.execute(
                        "CALL share_pickup_location(%s::int, %s::int, %s::double precision, %s::double precision)",
                        (res["p_mission_id"], donor_id, float(plat), float(plng)))
    if res["p_result"] == "accepted":
        # a new mission exists: tell the rider (assigned, or every on-duty rider on the open board)
        push.schedule(push.rider_dispatch(res["p_mission_id"]))
        return {"result": "accepted", "mission_id": res["p_mission_id"], "needs_ride": needs_ride,
                "message": "Thank you, you’re reserved for this request, please head to the hospital"}
    return {"result": "backup",
            "message": "This request is already filled, so you’re on the backup list and we’ll alert you if needed"}


@router.post("/{request_id}/decline")
async def decline(request_id: int, user: dict = Depends(donor_user)):
    """Not this time. No reason is asked for."""
    donor_id = user["user_id"]
    async with db.tx() as conn:
        cur = await conn.execute(
            """UPDATE donor_alert SET response = 'declined', responded_at = now(),
                      seen_at = coalesce(seen_at, now())
                WHERE request_id = %s AND donor_id = %s AND response = 'pending'""", (request_id, donor_id))
        if cur.rowcount == 0:
            cur = await conn.execute("SELECT response FROM donor_alert WHERE request_id = %s AND donor_id = %s",
                                     (request_id, donor_id))
            row = await cur.fetchone()
            if not row:
                raise HTTPException(404, {"error": "alert_not_found", "message": "This alert does not exist"})
            raise HTTPException(409, {"error": "already_responded",
                                      "message": f"You already answered this request ({row['response']})"})
    return {"result": "declined", "message": "Thanks for letting us know"}


@router.post("/{request_id}/cancel")
async def cancel_mission(request_id: int, user: dict = Depends(donor_user)):
    """I cannot come anymore. Cancels the mission and promotes the next eligible backup donor."""
    donor_id = user["user_id"]
    async with db.tx() as conn:
        try:
            cur = await conn.execute("CALL donor_cancel_mission(%s::int, %s::int, NULL, NULL)",
                                     (request_id, donor_id))
            res = await cur.fetchone()
        except psycopg.Error as exc:
            if exc.sqlstate == "BR003":
                raise HTTPException(404, {"error": "not_found", "message": "No such request"}) from exc
            if exc.sqlstate == "BR031":
                raise HTTPException(409, {"error": "cannot_cancel",
                                          "message": "This trip can no longer be cancelled from here"}) from exc
            raise
    promoted = res["p_promoted_donor_id"] is not None
    return {
        "cancelled": True,
        "promoted": promoted,
        "promoted_mission_id": res["p_promoted_mission_id"],
        "message": "Cancelled. A backup donor has been moved up." if promoted
                   else "Cancelled. We have reopened the search for another donor.",
    }


@router.post("/{request_id}/share-location")
async def share_location(request_id: int, body: dict, user: dict = Depends(donor_user)):
    """Donor consents to share their pickup pin with the assigned rider (auto-hidden after pickup)."""
    donor_id = user["user_id"]
    try:
        lat, lng = float(body["lat"]), float(body["lng"])
    except (KeyError, TypeError, ValueError) as exc:
        raise HTTPException(422, {"error": "bad_location", "message": "Latitude and longitude are required"}) from exc
    if not (20.5 <= lat <= 26.7 and 88.0 <= lng <= 92.7):
        raise HTTPException(422, {"error": "bad_location", "message": "Location must be inside Bangladesh"})
    async with db.tx() as conn:
        cur = await conn.execute(
            "SELECT mission_id FROM mission WHERE request_id = %s AND donor_id = %s AND status IN ('reserved', 'en_route')",
            (request_id, donor_id))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(404, {"error": "not_found", "message": "No active mission to share location for"})
        await conn.execute(
            "CALL share_pickup_location(%s::int, %s::int, %s::double precision, %s::double precision)",
            (row["mission_id"], donor_id, lat, lng))
    return {"shared": True}


async def _assert_on_request(conn, request_id: int, user_id: int) -> None:
    cur = await conn.execute(
        """SELECT 1 FROM blood_request r
            WHERE r.request_id = %s AND r.requester_id = %s
           UNION ALL
           SELECT 1 FROM donor_alert a
            WHERE a.request_id = %s AND a.donor_id = %s
           LIMIT 1""",
        (request_id, user_id, request_id, user_id),
    )
    if not await cur.fetchone():
        raise HTTPException(
            403,
            {"error": "not_on_request", "message": "Only the family and the donors on this request can read here"},
        )


@router.get("/{request_id}/messages")
async def thread(request_id: int, user: dict = Depends(donor_user)):
    """The masked thread with the family. No number is ever in it."""
    async with db.pool.connection() as conn:
        await _assert_on_request(conn, request_id, user["user_id"])
        cur = await conn.execute(
            """SELECT m.message_id, m.from_role, m.full_name, m.body, m.created_at
                 FROM v_request_messages m
                WHERE m.request_id = %s
                ORDER BY m.created_at""", (request_id,))
        return await cur.fetchall()


@router.post("/{request_id}/messages", status_code=201)
async def send(request_id: int, body: dict, user: dict = Depends(donor_user)):
    """A short masked message to the family. No number either way."""
    text = (body.get("body") or "").strip()
    if not 1 <= len(text) <= 500:
        raise HTTPException(422, {"error": "bad_message", "message": "Write between 1 and 500 characters"})
    async with db.tx() as conn:
        try:
            await conn.execute("CALL send_message(%s::int, %s::int, %s)", (request_id, user["user_id"], text))
        except HTTPException:
            raise
        except Exception as exc:                              # noqa: BLE001 - mapped to a clear answer
            code = getattr(exc, "sqlstate", None)
            if code == "BR045":
                raise HTTPException(422, {"error": "phone_in_message",
                                          "message": "Phone numbers cannot be shared in masked chat"}) from exc
            if code == "BR025":
                raise HTTPException(403, {"error": "not_on_request",
                                          "message": "Only the family and the donors on this request can write here"}) from exc
            raise HTTPException(409, {"error": "closed", "message": "This request is closed"}) from exc
    return {"sent": True}


@router.get("/{request_id}/health")
async def can_i_donate(request_id: int, user: dict = Depends(donor_user)):
    """Why a donor may not be allowed to accept, in words, before they try."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            "SELECT verdict, wait_until, valid_until FROM health_verdict WHERE donor_id = %s", (user["user_id"],))
        row = await cur.fetchone()
    # `wait_until` rides along so a Bangla screen can say the date in Bangla instead of quoting
    # this English sentence. Additive: every existing reader still gets `message`.
    if not row:
        return {"verdict": "unasked", "message": "Please answer the health questions first",
                "wait_until": None}
    if row["verdict"] == "can_donate":
        return {"verdict": "can_donate", "message": "You can donate today", "wait_until": None}
    if row["verdict"] == "wait":
        return {"verdict": "wait", "message": f"You can donate from {row['wait_until']}",
                "wait_until": row["wait_until"]}
    return {"verdict": "cannot", "message": "Please talk to the blood bank doctor about donating",
            "wait_until": None}


@router.post("/{request_id}/report")
async def report(request_id: int, body: dict, user: dict = Depends(donor_user)):
    """Report the family. Two independent reports block the account; one is only recorded."""
    reason = (body.get("reason") or "other").strip()
    async with db.tx() as conn:
        cur = await conn.execute("SELECT requester_id FROM blood_request WHERE request_id = %s", (request_id,))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(404, {"error": "not_found", "message": "No such request"})
        try:
            cur = await conn.execute("CALL report_user(%s::int, %s::int, %s::int, %s, NULL, NULL)",
                                     (request_id, user["user_id"], row["requester_id"], reason))
            out = await cur.fetchone()
        except Exception as exc:                              # noqa: BLE001 - mapped below
            if getattr(exc, "sqlstate", None) == "BR037":
                raise HTTPException(403, {"error": "not_on_request",
                                          "message": "You are not part of this request"}) from exc
            raise HTTPException(422, {"error": "bad_report", "message": "Pick a reason"}) from exc
    return {"recorded": True, "reports": out["p_reports"]}


@router.post("/{request_id}/call-me")
async def call_me(request_id: int, body: dict | None = None, user: dict = Depends(donor_user)):
    """One press, and the ops desk has a number and a task. No number is ever sent to the app."""
    note = (body or {}).get("note")
    async with db.tx() as conn:
        try:
            cur = await conn.execute("CALL request_call(%s::int, %s::int, %s, NULL)",
                                     (request_id, user["user_id"], note))
            row = await cur.fetchone()
        except Exception as exc:                              # noqa: BLE001
            if getattr(exc, "sqlstate", None) == "BR037":
                raise HTTPException(403, {"error": "not_on_request",
                                          "message": "Only a donor on this request can ask for a call"}) from exc
            raise
    return {"asked": True, "relay_id": row["p_relay_id"],
            "message": "Our team has your number and will call you"}
