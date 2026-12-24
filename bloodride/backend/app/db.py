"""Connection pool and the mapping from database errors to HTTP errors."""
import json
from contextlib import asynccontextmanager

import psycopg
from fastapi import HTTPException
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from .config import DATABASE_URL

# check= tests each connection before handing it out, so a database restart (or db.ps1 reset)
# doesn't leave the API with dead connections.
# Bounded pool + connection lifetime + statement timeout prevent the ~30 min hang (Bug 6).
pool = AsyncConnectionPool(
    DATABASE_URL,
    min_size=1,
    max_size=10,
    timeout=10.0,
    max_lifetime=1800,
    max_idle=300,
    open=False,
    kwargs={
        "row_factory": dict_row,
        "connect_timeout": 5,
        "options": "-c statement_timeout=15000 -c timezone=Asia/Dhaka",
    },
    check=AsyncConnectionPool.check_connection,
)

GROUPS = {"A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"}
BD_LAT_MIN, BD_LAT_MAX = 20.5, 26.7
BD_LNG_MIN, BD_LNG_MAX = 88.0, 92.7


def json_safe(data):
    """Convert dates, decimals, and UUIDs to JSON-safe primitives."""
    return json.loads(json.dumps(data, default=str))


def validate_bd_coords(lat: float, lng: float) -> tuple[float, float]:
    """Validate that coordinates fall inside Bangladesh's bounding box."""
    lat_f, lng_f = float(lat), float(lng)
    if not (BD_LAT_MIN <= lat_f <= BD_LAT_MAX and BD_LNG_MIN <= lng_f <= BD_LNG_MAX):
        raise HTTPException(422, {"error": "bad_location", "message": "Location must be inside Bangladesh"})
    return lat_f, lng_f


async def min_charity_fare_bdt(conn) -> int:
    """Current minimum fare from fare_rate, falling back to 80 BDT only if the table is empty."""
    cur = await conn.execute("SELECT min_fare_bdt FROM fare_rate ORDER BY effective_from DESC LIMIT 1")
    row = await cur.fetchone()
    return int(row["min_fare_bdt"]) if row and row["min_fare_bdt"] is not None else 80


# SQLSTATE codes raised by our triggers and procedures (db/triggers.sql, db/routines.sql)
NAMED_ERRORS = {
    "BR001": (409, "This donor cannot donate yet (inside the 90-day wait or unavailable)"),
    "BR002": (409, "The hospital has not approved this request yet"),
    "BR003": (404, "Request not found"),
    "BR004": (404, "This donor was not alerted for this request"),
    "BR005": (409, "A mission's status can only move forward"),
    "BR006": (409, "This request is closed"),
    "BR007": (409, "You have already answered this request"),
    "BR008": (403, "Only staff of this hospital can do this"),
    "BR012": (409, "This request was already approved or rejected"),
    "BR013": (401, "Wrong phone number or password"),
    "BR014": (409, "This phone number already has an account"),
    "BR015": (403, "This phone number is blocked from sending requests. Please contact the hospital."),
    "BR020": (409, "Health check must be cleared before accepting"),
    "BR021": (404, "Mission not found"),
    "BR022": (409, "Another rider already has this mission"),
    "BR023": (409, "Rider is not on duty"),
    "BR024": (409, "Rider already has an active trip"),
    "BR025": (403, "You are not part of this request"),
    "BR030": (409, "The donor must finish resting before drop-off"),
    "BR031": (409, "This action is not allowed in the current stage"),
    "BR032": (409, "That code does not match"),
    "BR033": (409, "Complete the safety checklist first"),
    "BR034": (403, "That record does not belong to you"),
    "BR035": (403, "You do not have permission for this action"),
    "BR036": (409, "This relay task is already closed"),
    "BR037": (403, "You are not part of this request"),
    "BR038": (409, "Rider has no open trip to track"),
    "BR039": (423, "Code entry is locked after too many wrong attempts. Contact ops."),
    "BR040": (409, "Ledger entries are append-only and cannot be modified or deleted"),
    "BR041": (409, "That charity fund does not have enough balance"),
    "BR042": (409, "This ride is already covered"),
    "BR043": (422, "Amount or value is out of range"),
    "BR044": (409, "This ride is already paid"),
    "BR045": (422, "Phone numbers cannot be shared in masked chat"),
    "BR046": (409, "Move closer to the pickup or drop-off point before confirming"),
    "BR047": (409, "Not enough blood bank stock for this component and blood group"),
    "BR048": (403, "Verify this phone number with a one-time code before signing in"),
    "BR050": (403, "The current password is not correct"),
    "BR051": (422, "Choose a password of at least 8 characters that is not a shared demo password"),
    "BR052": (409, "That payment status change is not allowed"),
    "BR053": (409, "The family did not ask a charity fund to cover this ride"),
}

# A constraint name or a column name is a map of the schema, so it never reaches a client. These
# three classes of database error answer with a fixed sentence instead of the server's own text.
_GENERIC_INPUT_ERRORS = {
    "23514": "One of the values sent is not allowed",
    "22P02": "One of the values sent is not in the expected format",
    "23503": "That record refers to something that does not exist",
}


def http_error(err: psycopg.Error) -> HTTPException:
    """Turn a named database error into a clear HTTP error; anything else is re-raised."""
    code = err.sqlstate or ""
    name = (err.diag.message_primary or "").split(":")[0]
    if code in NAMED_ERRORS:
        status, message = NAMED_ERRORS[code]
        return HTTPException(status, {"error": name, "message": message})
    if code == "23505" and "image_hash" in (err.diag.constraint_name or "") + (err.diag.message_detail or ""):
        return HTTPException(409, {"error": "slip_reused",
                                   "message": "This slip photo was already used for another request"})
    if code in ("23514", "22P02", "23503"):
        return HTTPException(422, {"error": "invalid_input", "message": _GENERIC_INPUT_ERRORS[code]})
    raise err


@asynccontextmanager
async def tx():
    """One connection, one transaction; named errors become HTTP errors."""
    async with pool.connection() as conn:
        try:
            async with conn.transaction():
                yield conn
        except psycopg.Error as err:
            raise http_error(err) from err


async def submit_pin_step(
    proc_sql: str,
    params: tuple,
    mission_id: int,
    *,
    mismatch_message: str,
    stage_message: str,
    too_far_message: str = "Move closer before confirming",
    not_yours_status: int = 404,
) -> dict:
    """Execute a PIN-verified procedure and apply shared BR032 attempt-lockout handling."""
    err_code = None
    err_detail = ""
    try:
        async with tx() as conn:
            cur = await conn.execute(proc_sql, params)
            return await cur.fetchone()
    except HTTPException as exc:
        err_code = getattr(exc.__cause__, "sqlstate", None)
        err_detail = str(getattr(getattr(exc.__cause__, "diag", None), "message_primary", "") or "")
        if err_code not in ("BR021", "BR030", "BR031", "BR032", "BR033", "BR034", "BR035", "BR039", "BR046"):
            raise
    except psycopg.Error as exc:
        err_code = exc.sqlstate
        err_detail = str(getattr(exc.diag, "message_primary", "") or "")

    if err_code == "BR032":
        async with tx() as lock_conn:
            lcur = await lock_conn.execute(
                "CALL record_failed_code_attempt(%s::int, NULL, NULL)", (mission_id,))
            lrow = await lcur.fetchone()
        attempts = lrow["p_attempts"] if lrow else None
        if lrow and lrow["p_locked"]:
            raise HTTPException(423, {
                "error": "code_locked",
                "message": "Code entry locked after 5 failed attempts. Contact ops.",
                "attempts": attempts,
            })
        raise HTTPException(409, {
            "error": "code_mismatch",
            "message": mismatch_message,
            "attempts": attempts,
        })
    if err_code == "BR039":
        raise HTTPException(423, {
            "error": "code_locked",
            "message": "Code entry locked after too many wrong attempts. Contact ops.",
        })
    if err_code == "BR046":
        if "rider_gps_stale" in err_detail:
            raise HTTPException(
                409,
                {"error": "rider_gps_stale", "message": "Turn on GPS and refresh location before confirming"},
            )
        raise HTTPException(409, {"error": "rider_too_far", "message": too_far_message})
    if err_code == "BR033":
        raise HTTPException(409, {"error": "checklist_missing", "message": "Tick the spare helmet and the phone first"})
    if err_code == "BR030":
        raise HTTPException(409, {"error": "rest_not_over", "message": "The donor must finish resting before drop-off"})
    if err_code == "BR021":
        raise HTTPException(404, {"error": "mission_not_found", "message": "Mission not found"})
    if err_code == "BR034":
        raise HTTPException(not_yours_status, {"error": "not_found" if not_yours_status == 404 else "not_your_mission",
                                                "message": "That trip is not yours"})
    if err_code == "BR035":
        raise HTTPException(403, {"error": "not_your_hospital", "message": "Only staff of this hospital can do this"})
    raise HTTPException(409, {"error": "wrong_stage", "message": stage_message})
