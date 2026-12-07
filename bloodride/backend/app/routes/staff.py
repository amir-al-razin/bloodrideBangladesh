"""Hospital staff: approve or reject requests for their own hospital. Approving sends the first
alert round straight away. A BloodRide admin sees every hospital."""
import json
from pathlib import Path

import psycopg
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse

from .. import db
from ..auth import staff_user
from ..config import UPLOAD_DIR
from .requests import start_alert_round, start_circle_round

router = APIRouter(prefix="/api/staff")


def _scope(user: dict, column: str = "hospital_id") -> tuple[str, tuple]:
    """Admins see all hospitals; staff only their own."""
    if user["account_type"] == "admin":
        return "TRUE", ()
    return f"{column} = %s", (user["hospital_id"],)


@router.get("/queue")
async def queue(user: dict = Depends(staff_user)):
    """Slips waiting for a decision at this hospital, oldest first and overdue on top."""
    where, args = _scope(user)
    async with db.pool.connection() as conn:
        cur = await conn.execute(f"SELECT * FROM v_slip_review_queue WHERE {where}", args)
        rows = await cur.fetchall()
    for r in rows:
        r.pop("image_path")
    return json.loads(json.dumps(rows, default=str))


@router.get("/recent")
async def recent(user: dict = Depends(staff_user)):
    """Decisions from the last 48 hours, with how the search is going."""
    where, args = _scope(user, "r.hospital_id")
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            f"""SELECT p.request_id, p.blood_group, p.bags_needed, p.urgency, p.hospital, p.status,
                       p.slip_status, p.approved_at, p.alerted, p.accepted, p.rounds,
                       u.full_name AS reviewed_by
                  FROM v_request_progress p
                  JOIN blood_request r USING (request_id)
                  JOIN requisition_slip s ON s.slip_id = r.slip_id
                  LEFT JOIN app_user u ON u.user_id = s.reviewed_by
                 WHERE s.check_status IN ('verified', 'rejected')
                   AND s.reviewed_at > now() - interval '48 hours'
                   AND {where}
                 ORDER BY s.reviewed_at DESC""", args)
        return json.loads(json.dumps(await cur.fetchall(), default=str))


async def _slip_of(conn, request_id: int, user: dict) -> dict:
    cur = await conn.execute(
        """SELECT r.slip_id, r.hospital_id, s.image_path FROM blood_request r
             JOIN requisition_slip s USING (slip_id) WHERE r.request_id = %s""", (request_id,))
    row = await cur.fetchone()
    if not row or (user["account_type"] != "admin" and row["hospital_id"] != user["hospital_id"]):
        raise HTTPException(404, {"error": "not_found", "message": "No such request for your hospital"})
    return row


@router.get("/requests/{request_id}/slip")
async def slip_image(request_id: int, user: dict = Depends(staff_user)):
    """The slip photo itself, behind the staff session."""
    async with db.pool.connection() as conn:
        row = await _slip_of(conn, request_id, user)
    path = Path(row["image_path"])
    if not path.is_file() or UPLOAD_DIR.resolve() not in path.resolve().parents:
        raise HTTPException(404, {"error": "not_found", "message": "The slip photo is missing"})
    return FileResponse(path)


async def _decide(request_id: int, user: dict, approve: bool) -> dict:
    async with db.tx() as conn:
        row = await _slip_of(conn, request_id, user)
        await conn.execute("CALL review_slip(%s::int, %s::int, %s::boolean)",
                           (row["slip_id"], user["user_id"], approve))
    result = {"request_id": request_id, "approved": approve}
    if approve:
        result["circle"] = await start_circle_round(request_id)   # round 0: the family's circle first
        result["search"] = await start_alert_round(request_id)
    return result


@router.post("/requests/{request_id}/approve")
async def approve(request_id: int, user: dict = Depends(staff_user)):
    """Approve the slip. Round 0 goes to the family's circle, then the first distance round."""
    return await _decide(request_id, user, True)


@router.post("/requests/{request_id}/reject")
async def reject(request_id: int, user: dict = Depends(staff_user)):
    """Reject the slip. No donor is ever alerted for it."""
    return await _decide(request_id, user, False)


# ---------------------------------------------------------------
# The counter (phase 1, slice 5). Staff confirm the arrival with the code on the donor's phone,
# then press one of three buttons. No reason is ever typed, and no disease is ever named.
# ---------------------------------------------------------------
@router.get("/counter")
async def counter(user: dict = Depends(staff_user)):
    """Every donor on the way, at the counter, or resting at this hospital."""
    where, args = _scope(user, "hospital_id")
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            f"""SELECT mission_id, request_id, donor_name AS donor_first_name, blood_group, status, travel_mode,
                       car_booked_at, pickup_at, donated_at, rest_minutes_left, fare_leg1, fare_leg2,
                       hospital
                  FROM v_live_missions
                 WHERE (status IN ('en_route', 'at_hospital', 'resting', 'returning')
                        OR (status = 'reserved' AND travel_mode = 'self')) AND {where}
                 ORDER BY last_move DESC""", args)
        return json.loads(json.dumps(await cur.fetchall(), default=str))


@router.post("/missions/{mission_id}/arrival")
async def arrival(mission_id: int, body: dict, user: dict = Depends(staff_user)):
    """The counter types the code on the donor's phone. That is the only way a mission becomes at_hospital."""
    async with db.tx() as conn:
        try:
            cur = await conn.execute("CALL arrival_at_counter(%s::int, %s::int, %s, NULL)",
                                     (mission_id, user["user_id"], (body.get("code") or "").strip()))
            row = await cur.fetchone()
        except psycopg.Error as exc:
            raise _counter_error(exc) from exc
    return {"status": row["p_status"]}


@router.post("/missions/{mission_id}/outcome")
async def outcome(mission_id: int, body: dict, user: dict = Depends(staff_user)):
    """Donated, not today, or cannot accept. No reason is ever typed."""
    async with db.tx() as conn:
        try:
            cur = await conn.execute("CALL record_outcome(%s::int, %s::int, %s, NULL, NULL)",
                                     (mission_id, user["user_id"], body.get("outcome")))
            row = await cur.fetchone()
        except psycopg.Error as exc:
            raise _counter_error(exc) from exc
    return {"status": row["p_status"], "donation_id": row["p_donation_id"]}


@router.post("/counter/sweep")
async def sweep_counter(body: dict | None = None, user: dict = Depends(staff_user)):
    """Close stale missions left at the counter past stale_hours (default 6)."""
    raw_hours = (body or {}).get("stale_hours", 6)
    try:
        stale_hours = int(raw_hours)
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, {"error": "bad_hours", "message": "stale_hours must be a whole number"}) from exc
    if stale_hours < 0 or stale_hours > 720:
        raise HTTPException(422, {"error": "bad_hours", "message": "stale_hours must be between 0 and 720"})
    hospital_id = None if user["account_type"] == "admin" else user["hospital_id"]
    async with db.tx() as conn:
        cur = await conn.execute(
            "SELECT mission_id, request_id FROM sweep_stale_missions(%s::int, %s::int)",
            (hospital_id, stale_hours))
        rows = await cur.fetchall()
    return {"swept": len(rows), "mission_ids": [r["mission_id"] for r in rows]}


@router.post("/expire-stale")
async def expire_stale(body: dict | None = None, user: dict = Depends(staff_user)):
    """Expire unfilled requests whose needed_by time has passed."""
    raw_hours = (body or {}).get("grace_hours", 2)
    try:
        grace_hours = int(raw_hours)
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, {"error": "bad_hours", "message": "grace_hours must be a whole number"}) from exc
    if grace_hours < 0 or grace_hours > 720:
        raise HTTPException(422, {"error": "bad_hours", "message": "grace_hours must be between 0 and 720"})
    async with db.tx() as conn:
        cur = await conn.execute("SELECT request_id FROM expire_stale_requests(%s::int)", (grace_hours,))
        rows = await cur.fetchall()
    return {"expired": len(rows), "request_ids": [r["request_id"] for r in rows]}


def _counter_error(exc: psycopg.Error) -> HTTPException:
    if exc.sqlstate == "BR032":
        return HTTPException(409, {"error": "code_mismatch",
                                   "message": "That code does not match the donor's phone"})
    if exc.sqlstate == "BR031":
        return HTTPException(409, {"error": "wrong_stage", "message": str(exc).split(": ", 1)[-1]})
    if exc.sqlstate in ("BR021", "BR035"):
        return HTTPException(404, {"error": "not_found", "message": "That mission is not yours"})
    return HTTPException(400, {"error": exc.sqlstate, "message": str(exc)})
