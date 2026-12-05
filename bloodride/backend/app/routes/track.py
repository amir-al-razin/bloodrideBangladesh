"""The patient's private tracking page and its live updates. Owner: Abir.

The trigger trg_notify_live_board sends NOTIFY live_board '<request_id>' whenever an alert or
the request changes. Each open page holds a server-sent-events stream; this endpoint LISTENs and
pushes a fresh snapshot of v_request_progress when its request id comes through.
"""
import asyncio
import json

import psycopg
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from psycopg.rows import dict_row

from .. import db
from ..config import ALERT_RADII_KM, APPROVAL_MINUTES, DATABASE_URL, WAVE_MINUTES

router = APIRouter(prefix="/api/track")


async def snapshot(conn, token: str) -> dict | None:
    cur = await conn.execute("SELECT * FROM v_request_progress WHERE tracking_token = %s", (token,))
    board = await cur.fetchone()
    if not board:
        return None
    cur = await conn.execute(
        """SELECT u.full_name AS donor, a.distance_km, m.status AS mission_status,
                  r2.full_name AS rider, rd.plate_no AS rider_plate,
                  m.pickup_code IS NOT NULL AS codes_ready
             FROM mission m
             LEFT JOIN rider rd ON rd.user_id = m.rider_id
             LEFT JOIN app_user r2 ON r2.user_id = rd.user_id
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
async def track_events(token: str):
    async with db.pool.connection() as conn:
        first = await snapshot(conn, token)
    if not first:
        raise HTTPException(404, {"error": "not_found", "message": "No request with this link"})
    request_id = str(first["request_id"])

    async def stream():
        yield f"data: {json.dumps(first)}\n\n"
        listen = await psycopg.AsyncConnection.connect(DATABASE_URL, autocommit=True, row_factory=dict_row)
        try:
            await listen.execute("LISTEN live_board")
            # Starlette cancels this generator when the browser goes away, so loop until then.
            while True:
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
