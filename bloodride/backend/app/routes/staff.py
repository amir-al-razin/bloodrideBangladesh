"""Hospital staff: approve or reject requests for their own hospital, manage blood bank stock,
and run the blood bank counter. Approving sends the first alert round straight away. A BloodRide
admin sees every hospital."""
import json
from pathlib import Path

import psycopg
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse

from .. import db
from ..auth import staff_user
from ..config import ALERT_RADII_KM, UPLOAD_DIR
from .requests import COMPONENTS, GROUPS, start_alert_round, start_circle_round

router = APIRouter(prefix="/api/staff")


def _scope(user: dict, column: str = "hospital_id") -> tuple[str, tuple]:
    """Admins see all hospitals; staff only their own."""
    if user["account_type"] == "admin":
        return "TRUE", ()
    return f"{column} = %s", (user["hospital_id"],)


@router.get("/queue")
async def queue(user: dict = Depends(staff_user)):
    """Slips waiting for a decision at this hospital, oldest first and overdue on top."""
    where, args = _scope(user, "q.hospital_id")
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            f"""SELECT q.*,
                       s.doctor_name, s.doctor_reg_no, s.issued_on, s.detected_component,
                       s.patient_uhid AS slip_patient_uhid, s.doctor_verified,
                       s.near_duplicate_of, s.dedup_conflict_of,
                       r.component, r.request_mode, r.patient_uhid,
                       r.search_round AS rounds, r.last_widened_at,
                       coalesce(st.units_available, 0) AS stock_units_available
                  FROM v_slip_review_queue q
                  JOIN requisition_slip s ON s.slip_id = q.slip_id
                  JOIN blood_request r ON r.request_id = q.request_id
                  LEFT JOIN blood_bank_stock st
                         ON st.hospital_id = r.hospital_id
                        AND st.component = r.component
                        AND st.blood_group = r.blood_group
                 WHERE {where}
                 ORDER BY q.escalated_at IS NULL, q.created_at""",
            args,
        )
        rows = await cur.fetchall()
    for r in rows:
        r.pop("image_path", None)
        rnd = int(r.get("rounds") or 0)
        r["radius_km"] = ALERT_RADII_KM[max(0, min(rnd, len(ALERT_RADII_KM)) - 1)] if ALERT_RADII_KM else None
    return json.loads(json.dumps(rows, default=str))


@router.get("/recent")
async def recent(user: dict = Depends(staff_user)):
    """Decisions from the last 48 hours, with how the search is going."""
    where, args = _scope(user, "r.hospital_id")
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            f"""SELECT p.request_id, p.blood_group, p.bags_needed, p.urgency, p.hospital, p.status,
                       p.slip_status, p.approved_at, p.alerted, p.accepted, p.rounds,
                       u.full_name AS reviewed_by,
                       CASE WHEN s.check_status = 'rejected' THEN u.full_name END AS rejected_by,
                       s.reviewed_at, s.verifier_role,
                       r.component, r.request_mode, r.fulfilled_from_stock_at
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
        result["circle"] = await start_circle_round(request_id)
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


@router.post("/requests/{request_id}/cancel")
async def cancel_request(request_id: int, user: dict = Depends(staff_user)):
    """Cancel an open/searching/filled request for this hospital."""
    async with db.tx() as conn:
        await _slip_of(conn, request_id, user)
        cur = await conn.execute(
            "SELECT status FROM blood_request WHERE request_id = %s FOR UPDATE",
            (request_id,),
        )
        req = await cur.fetchone()
        if not req:
            raise HTTPException(404, {"error": "not_found", "message": "No such request"})
        if req["status"] in ("closed", "cancelled", "expired"):
            raise HTTPException(409, {"error": "request_closed", "message": "This request is already closed"})
        in_prog = await conn.execute(
            """SELECT 1 FROM mission
                WHERE request_id = %s AND status IN ('at_hospital', 'resting', 'returning', 'completed')
                LIMIT 1""",
            (request_id,),
        )
        if await in_prog.fetchone():
            raise HTTPException(409, {"error": "mission_in_progress",
                                      "message": "A donor is already at the hospital or completed"})
        await conn.execute(
            "UPDATE mission SET status = 'cancelled' WHERE request_id = %s AND status IN ('reserved', 'en_route')",
            (request_id,),
        )
        await conn.execute(
            "UPDATE blood_request SET status = 'cancelled' WHERE request_id = %s",
            (request_id,),
        )
        await conn.execute("SELECT pg_notify('live_board', %s)", (str(request_id),))
    return {"cancelled": True, "request_id": request_id}


@router.get("/stock")
async def list_stock(hospital_id: int | None = None, user: dict = Depends(staff_user)):
    """Blood bank inventory for this hospital (or all/selected for admin)."""
    if user["account_type"] != "admin":
        where, args = "st.hospital_id = %s", (user["hospital_id"],)
    elif hospital_id is not None:
        where, args = "st.hospital_id = %s", (hospital_id,)
    else:
        where, args = "TRUE", ()
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            f"""SELECT st.hospital_id, h.name AS hospital, st.component, st.blood_group,
                       st.units_available, st.updated_at
                  FROM blood_bank_stock st
                  JOIN hospital h USING (hospital_id)
                 WHERE {where}
                 ORDER BY st.hospital_id, st.component, st.blood_group""",
            args,
        )
        rows = await cur.fetchall()
    return json.loads(json.dumps(rows, default=str))


@router.post("/stock")
async def update_stock(body: dict, user: dict = Depends(staff_user)):
    """Set available units for a component and blood group at this hospital."""
    component = (body.get("component") or "").strip().lower()
    blood_group = (body.get("blood_group") or "").strip()
    if component not in COMPONENTS:
        raise HTTPException(422, {"error": "bad_component", "message": "Choose a valid component"})
    if blood_group not in GROUPS:
        raise HTTPException(422, {"error": "bad_blood_group", "message": "Choose a valid blood group"})
    try:
        units = int(body.get("units_available"))
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, {"error": "bad_units", "message": "units_available must be a whole number"}) from exc
    if units < 0 or units > 500:
        raise HTTPException(422, {"error": "bad_units", "message": "units_available must be between 0 and 500"})

    target_hospital = user["hospital_id"]
    if user["account_type"] == "admin" and body.get("hospital_id") is not None:
        target_hospital = int(body["hospital_id"])

    async with db.tx() as conn:
        cur = await conn.execute(
            """INSERT INTO blood_bank_stock (hospital_id, component, blood_group, units_available, updated_at, updated_by)
               VALUES (%s, %s, %s, %s, now(), %s)
               ON CONFLICT (hospital_id, component, blood_group) DO UPDATE
                  SET units_available = EXCLUDED.units_available,
                      updated_at      = now(),
                      updated_by      = EXCLUDED.updated_by
               RETURNING hospital_id, component, blood_group, units_available, updated_at""",
            (target_hospital, component, blood_group, units, user["user_id"]),
        )
        row = await cur.fetchone()
    return json.loads(json.dumps(row, default=str))


@router.post("/requests/{request_id}/fulfill-stock")
async def fulfill_stock(request_id: int, body: dict | None = None, user: dict = Depends(staff_user)):
    """Fulfil a blood request directly from blood bank stock and optionally spawn a replacement search."""
    spawn_replacement = bool((body or {}).get("spawn_replacement", True))
    async with db.tx() as conn:
        try:
            cur = await conn.execute(
                "CALL fulfill_from_stock(%s::int, %s::int, %s::boolean, NULL, NULL)",
                (request_id, user["user_id"], spawn_replacement),
            )
            res = await cur.fetchone()
        except psycopg.Error as exc:
            if exc.sqlstate == "BR047":
                raise HTTPException(409, {"error": "insufficient_stock",
                                          "message": "Not enough stock units available for this request"}) from exc
            if exc.sqlstate == "BR008":
                raise HTTPException(403, {"error": "not_allowed", "message": "Not your hospital"}) from exc
            if exc.sqlstate == "BR003":
                raise HTTPException(404, {"error": "not_found", "message": "Request not found"}) from exc
            if exc.sqlstate in ("BR006", "BR012"):
                raise HTTPException(409, {"error": "request_closed", "message": "This request cannot be fulfilled from stock"}) from exc
            raise
    replacement_id = res["p_replacement_request_id"]
    out = {
        "fulfilled": True,
        "request_id": request_id,
        "remaining_units": res["p_remaining"],
        "replacement_request_id": replacement_id,
    }
    if replacement_id is not None:
        out["replacement_circle"] = await start_circle_round(replacement_id)
        out["replacement_search"] = await start_alert_round(replacement_id)
    return out


# ---------------------------------------------------------------
# The counter (phase 1, slice 5). Staff confirm the arrival with the code on the donor's phone,
# then press one of three buttons. No reason is ever typed, and no disease is ever named.
# ---------------------------------------------------------------
@router.get("/counter")
async def counter(user: dict = Depends(staff_user)):
    """Every donor on the way, at the counter, or resting at this hospital."""
    where, args = _scope(user, "v.hospital_id")
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            f"""SELECT v.mission_id, v.request_id,
                       split_part(btrim(v.donor_name), ' ', 1) AS donor_first_name,
                       v.blood_group, v.status, v.travel_mode,
                       v.car_booked_at, v.pickup_at, v.donated_at, v.rest_minutes_left, v.fare_leg1, v.fare_leg2,
                       v.hospital, m.code_locked_at, m.code_attempts
                  FROM v_live_missions v
                  JOIN mission m ON m.mission_id = v.mission_id
                 WHERE (v.status IN ('en_route', 'at_hospital', 'resting', 'returning')
                        OR (v.status = 'reserved' AND v.travel_mode = 'self')) AND {where}
                 ORDER BY v.last_move DESC""", args)
        return json.loads(json.dumps(await cur.fetchall(), default=str))


@router.post("/missions/{mission_id}/arrival")
async def arrival(mission_id: int, body: dict, user: dict = Depends(staff_user)):
    """The counter types the code on the donor's phone. That is the only way a mission becomes at_hospital."""
    err_exc = None
    try:
        async with db.tx() as conn:
            cur = await conn.execute("CALL arrival_at_counter(%s::int, %s::int, %s, NULL)",
                                     (mission_id, user["user_id"], (body.get("code") or "").strip()))
            row = await cur.fetchone()
        return {"status": row["p_status"]}
    except HTTPException as exc:
        err_exc = exc.__cause__
        if not isinstance(err_exc, psycopg.Error):
            raise
    except psycopg.Error as exc:
        err_exc = exc

    if err_exc.sqlstate == "BR032":
        async with db.tx() as lock_conn:
            lcur = await lock_conn.execute(
                "CALL record_failed_code_attempt(%s::int, NULL, NULL)", (mission_id,))
            lrow = await lcur.fetchone()
        if lrow and lrow["p_locked"]:
            raise HTTPException(423, {"error": "code_locked",
                                      "message": "Code entry locked after 5 failed attempts. Contact ops.",
                                      "attempts": lrow["p_attempts"]}) from err_exc
        raise HTTPException(409, {"error": "code_mismatch",
                                  "message": "That code does not match the donor's phone",
                                  "attempts": lrow["p_attempts"] if lrow else None}) from err_exc
    raise _counter_error(err_exc) from err_exc


@router.post("/missions/{mission_id}/outcome")
async def outcome(mission_id: int, body: dict, user: dict = Depends(staff_user)):
    """Donated, not today, or cannot accept. No reason is ever typed."""
    outcome_val = body.get("outcome")
    wait_days = body.get("wait_days")
    if wait_days is not None:
        try:
            wait_days = int(wait_days)
        except (TypeError, ValueError) as exc:
            raise HTTPException(422, {"error": "bad_wait_days", "message": "wait_days must be a whole number"}) from exc
        if wait_days <= 0 or wait_days > 365:
            raise HTTPException(422, {"error": "bad_wait_days", "message": "wait_days must be between 1 and 365"})

    async with db.tx() as conn:
        try:
            cur = await conn.execute("CALL record_outcome(%s::int, %s::int, %s, NULL, NULL)",
                                     (mission_id, user["user_id"], outcome_val))
            row = await cur.fetchone()
            if outcome_val == "not_today" and wait_days is not None:
                await conn.execute("CALL record_temp_deferral(%s::int, %s::int, %s::int)",
                                   (mission_id, user["user_id"], wait_days))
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
    """Expire unfilled requests whose needed_by time has passed (scoped to caller's hospital)."""
    raw_hours = (body or {}).get("grace_hours", 2)
    try:
        grace_hours = int(raw_hours)
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, {"error": "bad_hours", "message": "grace_hours must be a whole number"}) from exc
    if grace_hours < 0 or grace_hours > 720:
        raise HTTPException(422, {"error": "bad_hours", "message": "grace_hours must be between 0 and 720"})
    hospital_id = None if user["account_type"] == "admin" else user["hospital_id"]
    async with db.tx() as conn:
        cur = await conn.execute(
            "SELECT request_id FROM expire_stale_requests(%s::int, %s::int)",
            (grace_hours, hospital_id))
        rows = await cur.fetchall()
    return {"expired": len(rows), "request_ids": [r["request_id"] for r in rows]}


def _counter_error(exc: psycopg.Error) -> HTTPException:
    if exc.sqlstate == "BR039":
        return HTTPException(423, {"error": "code_locked",
                                   "message": "Code entry is locked after too many wrong attempts"})
    if exc.sqlstate == "BR032":
        return HTTPException(409, {"error": "code_mismatch",
                                   "message": "That code does not match the donor's phone"})
    if exc.sqlstate == "BR031":
        return HTTPException(409, {"error": "wrong_stage", "message": "This mission is not at the right stage"})
    if exc.sqlstate in ("BR021", "BR035"):
        return HTTPException(404, {"error": "not_found", "message": "That mission is not yours"})
    return HTTPException(400, {"error": "counter_action_failed", "message": "Could not update mission at the counter"})
