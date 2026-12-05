"""What a donor sees after an alert: details, seen, Accept / Can't donate. Owner: Farhan.
The donor is the signed-in account; the alert is addressed by request id.
"""
import psycopg
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import db
from ..auth import donor_user

router = APIRouter(prefix="/api/alerts")


class AcceptBody(BaseModel):
    share_phone: bool = False


@router.get("/{request_id}")
async def alert_details(request_id: int, user: dict = Depends(donor_user)):
    donor_id = user["user_id"]
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT a.request_id, a.donor_id, u.full_name AS donor, a.distance_km, a.round_no,
                      a.response, a.seen_at, r.blood_group, r.bags_needed, r.urgency, r.needed_by,
                      r.status AS request_status, h.name AS hospital, h.address,
                      ST_Y(h.location::geometry) AS lat, ST_X(h.location::geometry) AS lng,
                      (SELECT count(*) FROM mission m WHERE m.request_id = r.request_id
                          AND m.status NOT IN ('cancelled', 'failed_screening')) AS bags_filled,
                      mine.mission_id, mine.status AS mission_status, mine.arrival_code,
                      mine.pickup_at, mine.donated_at, mine.rest_minutes,
                      mine.car_booked_at,
                      greatest(0, ceil(extract(epoch FROM (coalesce(mine.donated_at, now())
                        + make_interval(mins => mine.rest_minutes) - now())) / 60)::int)
                        AS rest_minutes_left,
                      (SELECT t.quoted_fare_bdt FROM trip t WHERE t.mission_id = mine.mission_id
                        AND t.leg_no = 2) AS return_fare,
                      (SELECT ru.full_name || ' · ' || rd.plate_no
                         FROM rider rd JOIN app_user ru ON ru.user_id = rd.user_id
                        WHERE rd.user_id = mine.rider_id) AS rider_card
                 FROM donor_alert a
                 JOIN blood_request r USING (request_id)
                 JOIN hospital h USING (hospital_id)
                 JOIN app_user u ON u.user_id = a.donor_id
                 LEFT JOIN mission mine ON mine.request_id = a.request_id AND mine.donor_id = a.donor_id
                WHERE a.request_id = %s AND a.donor_id = %s""", (request_id, donor_id))
        row = await cur.fetchone()
    if not row:
        raise HTTPException(404, {"error": "alert_not_found", "message": "This alert does not exist"})
    return row


@router.post("/{request_id}/seen")
async def mark_seen(request_id: int, user: dict = Depends(donor_user)):
    donor_id = user["user_id"]
    async with db.tx() as conn:
        cur = await conn.execute(
            """UPDATE donor_alert SET seen_at = now()
                WHERE request_id = %s AND donor_id = %s AND seen_at IS NULL""", (request_id, donor_id))
    return {"updated": cur.rowcount}


@router.post("/{request_id}/accept")
async def accept(request_id: int, body: AcceptBody, user: dict = Depends(donor_user)):
    donor_id = user["user_id"]
    async with db.tx() as conn:
        try:
            cur = await conn.execute("CALL accept_request(%s::int, %s::int, %s::boolean)",
                                     (request_id, donor_id, body.share_phone))
            res = await cur.fetchone()
        except psycopg.Error as exc:
            messages = {
                "BR020": (409, "health_not_cleared",
                          "You cannot donate today. Answer the health questions on your page, or wait for the date shown there"),
                "BR007": (409, "already_responded", "You already answered this request"),
                "BR006": (409, "request_closed", "This request is already closed"),
                "BR004": (404, "alert_not_found", "This alert is not yours"),
            }
            if exc.sqlstate in messages:
                status, error, message = messages[exc.sqlstate]
                raise HTTPException(status, {"error": error, "message": message}) from exc
            raise
    if res["p_result"] == "accepted":
        return {"result": "accepted", "mission_id": res["p_mission_id"],
                "message": "Thank you, you’re reserved for this request, please head to the hospital"}
    return {"result": "backup",
            "message": "This request is already filled, so you’re on the backup list and we’ll alert you if needed"}


@router.post("/{request_id}/decline")
async def decline(request_id: int, user: dict = Depends(donor_user)):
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


@router.get("/{request_id}/messages")
async def thread(request_id: int, user: dict = Depends(donor_user)):
    """The masked thread with the family. No number is ever in it."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT m.message_id, m.from_role, m.full_name, m.body, m.created_at
                 FROM v_request_messages m
                WHERE m.request_id = %s
                ORDER BY m.created_at""", (request_id,))
        return await cur.fetchall()


@router.post("/{request_id}/messages", status_code=201)
async def send(request_id: int, body: dict, user: dict = Depends(donor_user)):
    text = (body.get("body") or "").strip()
    if not 1 <= len(text) <= 500:
        raise HTTPException(422, {"error": "bad_message", "message": "Write between 1 and 500 characters"})
    async with db.tx() as conn:
        try:
            await conn.execute("CALL send_message(%s::int, %s::int, %s)", (request_id, user["user_id"], text))
        except Exception as exc:                              # noqa: BLE001 - mapped to a clear answer
            code = getattr(exc, "sqlstate", None)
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
    if not row:
        return {"verdict": "unasked", "message": "Please answer the health questions first"}
    if row["verdict"] == "can_donate":
        return {"verdict": "can_donate", "message": "You can donate today"}
    if row["verdict"] == "wait":
        return {"verdict": "wait", "message": f"You can donate from {row['wait_until']}"}
    return {"verdict": "cannot", "message": "Please talk to the blood bank doctor about donating"}
