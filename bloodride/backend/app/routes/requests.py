"""Hospitals and blood requests. Owner: package 1 and package 5.

POST /api/requests saves the slip and the request (guest account if needed), reads the slip
(OCR + auto_check_slip, a hint for staff) and tells the hospital's staff. Donors are alerted only
after a staff member approves it (routes/staff.py), then search.py widens the search on a timer.
"""
import asyncio
import hashlib
import logging
import os
import uuid

import psycopg
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from .. import db, notify, push, slip_check, sms
from ..config import ALERT_BATCH, ALERT_RADII_KM, ALERT_RADIUS_KM, MAX_SLIP_BYTES, UPLOAD_DIR
from .auth import clean_phone

router = APIRouter(prefix="/api")
logger = logging.getLogger("bloodride.requests")
DHAKA = timezone(timedelta(hours=6))                       # Bangladesh has no daylight saving
GROUPS = {"A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"}
COMPONENTS = {"whole_blood", "rcc", "ffp", "cryo", "plt_conc", "plt_apheresis", "prp"}
REQUEST_MODES = {"voluntary", "stock_swap", "replacement", "exchange"}


def _valid_image_magic(data: bytes) -> bool:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return True
    if data.startswith(b"\xff\xd8\xff"):
        return True
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return True
    if data.startswith((b"GIF87a", b"GIF89a")):
        return True
    return False


@router.get("/hospitals")
async def hospitals():
    """The hospitals a family can choose from, for the QR poster and the form."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            "SELECT hospital_id, name, address FROM hospital ORDER BY hospital_id")
        return await cur.fetchall()


@router.get("/hospitals/{hospital_id}")
async def hospital(hospital_id: int):
    """One hospital, by id."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            "SELECT hospital_id, name, address FROM hospital WHERE hospital_id = %s", (hospital_id,))
        row = await cur.fetchone()
    if not row:
        raise HTTPException(404, {"error": "hospital_not_found", "message": "Unknown hospital"})
    return row


@router.get("/communities")
async def communities():
    """The circles a family can aim a request at. A claim needs a family code to be trusted."""
    async with db.pool.connection() as conn:
        cur = await conn.execute("SELECT community_id, name, kind FROM community ORDER BY kind, name")
        return await cur.fetchall()


@router.get("/hospitals/{hospital_id}/donors")
async def donors_near_hospital(hospital_id: int):
    """Eligible, available donors per blood group within the first-round radius of a hospital.
    Same rules as donors_in_ring (90-day wait, availability), so the number is who would be alerted."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT g.blood_group, count(d.user_id) AS nearby
                 FROM unnest(ARRAY['A+','A-','B+','B-','AB+','AB-','O+','O-']) AS g(blood_group)
                 CROSS JOIN (SELECT location FROM hospital WHERE hospital_id = %s) h
                 LEFT JOIN donor d
                        ON d.blood_group = g.blood_group AND d.is_available
                       AND (d.next_eligible_date IS NULL OR d.next_eligible_date <= current_date)
                       AND ST_DWithin(d.home_location, h.location, %s * 1000)
                GROUP BY g.blood_group""", (hospital_id, ALERT_RADIUS_KM))
        rows = await cur.fetchall()
        if not rows:
            raise HTTPException(404, {"error": "hospital_not_found", "message": "Unknown hospital"})
        scur = await conn.execute(
            """SELECT component, blood_group, units_available, updated_at
                 FROM blood_bank_stock
                WHERE hospital_id = %s
                ORDER BY component, blood_group""",
            (hospital_id,))
        stock = await scur.fetchall()
    return {"radius_km": ALERT_RADIUS_KM, "groups": {r["blood_group"]: r["nearby"] for r in rows}, "stock": stock}


async def start_circle_round(request_id: int) -> dict:
    """Round 0: the circle the family named, before any map circle is drawn.
    A family that could not prove it belongs to the circle gets no round 0; that is not an error."""
    async with db.tx() as conn:
        try:
            cur = await conn.execute("SELECT send_circle_wave(%s::int, %s::int)",
                                     (request_id, ALERT_BATCH))
            alerted = (await cur.fetchone())["send_circle_wave"]
        except psycopg.Error as exc:
            if exc.sqlstate == "BR017":                # circle_unverified
                return {"circle": "unverified", "alerted": 0}
            raise
    if alerted:
        background(fanout_round(request_id, 0))
    return {"circle": "alerted", "alerted": alerted}


async def send_round_on(conn, request_id: int) -> dict:
    """One widening round inside the caller's transaction. Used by approval and by the escalation
    worker, which must hold its advisory lock across the whole tick instead of opening a second
    connection. Returns the round, the radius and how many donors were newly alerted."""
    cur = await conn.execute("SELECT search_round FROM blood_request WHERE request_id = %s", (request_id,))
    done = (await cur.fetchone())["search_round"]
    radius = ALERT_RADII_KM[min(done, len(ALERT_RADII_KM) - 1)]
    cur = await conn.execute("CALL send_alert_wave(%s::int, %s::numeric, %s::int)",
                             (request_id, radius, ALERT_BATCH))
    res = await cur.fetchone()
    return {"round": res["p_round"], "alerted": res["p_alerted"], "radius_km": radius}


async def fanout_round(request_id: int, round_no: int) -> None:
    """Tell the newly alerted donors through every channel: Telegram/web push channels, FCM and
    PWA Web Push, and one SMS with the alert deep link. Runs after the database has committed and
    never raises: a carrier outage cannot undo an alert."""
    try:
        await notify.alert_round(request_id, round_no)
    except Exception as exc:                       # noqa: BLE001
        logger.warning("request %s round %s: channel fan-out failed: %s", request_id, round_no, exc)
    try:
        await push.donor_alert(request_id, round_no)
        await sms.alert_round(request_id, round_no)
    except Exception as exc:                       # noqa: BLE001
        logger.warning("request %s round %s: push/sms fan-out failed: %s", request_id, round_no, exc)


async def drain_background() -> None:
    """Wait for the round fan-out. Tests call this; a request path never does."""
    for task in list(_sending):
        try:
            await task
        except Exception:                          # noqa: BLE001 - already logged
            pass


async def start_alert_round(request_id: int) -> dict:
    """Send the next alert round, each one wider (ALERT_RADII_KM). Used on approval and by the
    escalation worker."""
    async with db.tx() as conn:
        res = await send_round_on(conn, request_id)
    if res["alerted"]:
        background(fanout_round(request_id, res["round"]))
    return res


def background(coro) -> None:
    task = asyncio.create_task(coro)
    _sending.add(task)                         # keep a reference until it finishes
    task.add_done_callback(_sending.discard)


_sending: set[asyncio.Task] = set()


@router.post("/requests", status_code=201)
async def create_request(
    hospital_id: int = Form(...),
    full_name: str = Form(..., min_length=2, max_length=80),
    phone: str = Form(...),
    blood_group: str = Form(...),
    bags_needed: int = Form(..., ge=1, le=10),
    urgency: str = Form(...),
    needed_by: str = Form(...),             # from <input type="datetime-local">, Dhaka time
    slip: UploadFile = File(...),
    community_id: int | None = Form(None),
    community_code: str | None = Form(None),      # a family invite code; without it the claim is unproven
    needs_fare_help: bool = Form(False),          # family asks a campus charity fund to cover the rider fare
    component: str = Form("whole_blood"),
    request_mode: str = Form("voluntary"),
    patient_uhid: str | None = Form(None),
):
    """A family sends a request with a photo of the doctor's slip. No account needed."""
    phone = clean_phone(phone)
    if blood_group not in GROUPS:
        raise HTTPException(422, {"error": "bad_blood_group", "message": "Choose a blood group"})
    if urgency not in ("emergency", "urgent", "scheduled"):
        raise HTTPException(422, {"error": "bad_urgency", "message": "Choose how urgent it is"})
    component_clean = (component or "whole_blood").strip().lower()
    if component_clean not in COMPONENTS:
        raise HTTPException(422, {"error": "bad_component", "message": "Choose a valid blood component"})
    mode_clean = (request_mode or "voluntary").strip().lower()
    if mode_clean not in REQUEST_MODES:
        raise HTTPException(422, {"error": "bad_request_mode", "message": "Choose a valid request mode"})
    uhid_clean = (patient_uhid or "").strip()[:32] or None

    try:
        when = datetime.fromisoformat(needed_by)
    except ValueError:
        raise HTTPException(422, {"error": "bad_time", "message": "Enter when the blood is needed"})
    if when.tzinfo is None:
        when = when.replace(tzinfo=DHAKA)
    now_dhaka = datetime.now(DHAKA)
    if when < now_dhaka - timedelta(hours=1):
        raise HTTPException(422, {"error": "bad_time", "message": "The time needed is in the past"})
    if when > now_dhaka + timedelta(days=30):
        raise HTTPException(422, {"error": "bad_time", "message": "Needed-by time must be within 30 days"})

    if not (slip.content_type or "").startswith("image/"):
        raise HTTPException(422, {"error": "bad_slip", "message": "Upload a photo of the doctor's slip"})
    # Read one byte past the limit rather than the whole upload: an oversized file is refused before
    # it is held in memory. 413 means "the request itself is too big", which is what happened.
    data = await slip.read(MAX_SLIP_BYTES + 1)
    if len(data) > MAX_SLIP_BYTES:
        raise HTTPException(413, {"error": "slip_too_large",
                                  "message": f"The slip photo must be under {MAX_SLIP_BYTES // (1024 * 1024)} MB"})
    if not data:
        raise HTTPException(400, {"error": "bad_slip", "message": "Upload a photo of the doctor's slip"})
    if not _valid_image_magic(data):
        # a renamed executable or a PDF fails here, before the hash, the disk or the database
        raise HTTPException(400, {"error": "bad_slip",
                                  "message": "The uploaded file is not a valid JPEG, PNG, or WebP image"})
    ok_dims, dim_msg = slip_check.validate_image_dimensions(data)
    if not ok_dims:
        raise HTTPException(422, {"error": "slip_too_large_pixels", "message": dim_msg})

    digest = hashlib.sha256(data).hexdigest()
    ext = {"image/png": ".png", "image/webp": ".webp", "image/gif": ".gif"}.get(slip.content_type, ".jpg")
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    path = UPLOAD_DIR / f"{digest}{ext}"
    part_path = UPLOAD_DIR / f"{digest}.{uuid.uuid4().hex}.part"
    part_path.write_bytes(data)

    try:
        async with db.tx() as conn:
            cur = await conn.execute(
                "CALL submit_request(%s::int, %s, %s, %s, %s::int, %s, %s::timestamptz, %s, %s, %s::int, %s)",
                (hospital_id, full_name.strip(), phone, blood_group, bags_needed, urgency, when,
                 str(path), digest, community_id, (community_code or "").strip().upper() or None))
            created = await cur.fetchone()
            await conn.execute(
                """UPDATE blood_request
                      SET component = %s, request_mode = %s, patient_uhid = %s,
                          needs_fare_help = %s
                    WHERE request_id = %s""",
                (component_clean, mode_clean, uhid_clean, bool(needs_fare_help), created["p_request_id"]))
        os.replace(part_path, path)
    except Exception:
        part_path.unlink(missing_ok=True)
        raise

    request_id, token = created["p_request_id"], created["p_token"]

    # automated slip verification: perceptual near-duplicate hash + OCR + BMDC lookup + doctor/date dedup
    check = {
        "check_status": "needs_review",
        "failed_checks": [],
        "near_duplicate_of": None,
        "doctor_verified": False,
        "dedup_conflict_of": None,
    }
    try:
        dhash = await asyncio.to_thread(slip_check.compute_dhash, str(path))
        text = await asyncio.to_thread(slip_check.read_slip, str(path))
        async with db.tx() as conn:
            cur = await conn.execute(
                """SELECT c.check_status, c.failed_checks, c.near_duplicate_of,
                          c.doctor_verified, c.dedup_conflict_of
                     FROM blood_request r, verify_slip_automated(r.slip_id, %s::text, %s::text) c
                    WHERE r.request_id = %s""", (text, dhash, request_id))
            row = await cur.fetchone()
            if row:
                check = row
            if check["check_status"] == "auto_verified":
                await conn.execute(
                    "UPDATE blood_request SET standby_pinged_at = now() WHERE request_id = %s",
                    (request_id,))
    except Exception as exc:                       # noqa: BLE001
        logger.warning("request %s: automated slip check failed, falling back to needs_review: %s",
                       request_id, exc)

    background(notify.staff_new_request(request_id))
    if check and check["check_status"] == "auto_verified":
        background(notify.standby_ping(request_id))
    return {"request_id": request_id, "tracking_token": token,
            "component": component_clean, "request_mode": mode_clean,
            "slip_status": check["check_status"], "failed_checks": check["failed_checks"],
            "near_duplicate_of": check["near_duplicate_of"],
            "doctor_verified": check["doctor_verified"],
            "dedup_conflict_of": check["dedup_conflict_of"],
            "ocr_available": slip_check.ocr_available()}
