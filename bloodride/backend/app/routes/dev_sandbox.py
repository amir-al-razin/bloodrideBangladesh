"""Developer-only sandbox controls, mounted at /api/dev when ENVIRONMENT is not production.

Why it exists: testing five roles on one laptop (or showing the pilot to a hospital on one phone)
used to mean five sign-ins, editing GPS coordinates by hand, and waiting twenty minutes for the
post-donation rest timer. That friction is what makes a demo fail at minute two.

Rules this file keeps:
  * every route depends on `_require_dev_mode`, so the whole surface answers 404 in production;
  * main.py also refuses to mount the router in production, so there are two independent locks;
  * a session is created the same way a password login does it (a `user_session` row plus the
    http-only cookie from `routes.auth._set_session_cookie`), never a shortcut of its own;
  * the GPS fix is written by `set_rider_location`, the same procedure `POST /api/rider/me/location`
    calls, so the `live_board` NOTIFY fires exactly as it does on a real phone;
  * the rest timer is wound back on `mission.donated_at`, the only column the BR030 check reads.
    No trigger watches that column, so no stage is skipped and no audit row is rewritten.

The verification codes (pickup, arrival, drop-off) appear in the state payload on purpose: in a
single-browser walkthrough the tester is the donor, the rider and the counter at once. In production
this module does not exist.
"""
import json
import uuid
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response
from pydantic import BaseModel

from .. import config, db, escalation, events, push
from ..auth import current_user
from ..config import SESSION_COOKIE
from .auth import _set_session_cookie          # the same cookie the password login sets

# A database with this few donors is a pilot database (1/1/1 DGH Demo); a demo database has 3,000+.
# Module level so a test can move the line instead of building a second database.
PILOT_DONOR_MAX = 10

# A drawn slip, marked SAMPLE, with a made-up hospital, doctor and patient. It is committed, so a
# fresh checkout has it. Never point this at a photograph of a real slip.
SAMPLE_SLIP = Path(__file__).resolve().parent.parent / "dev_assets" / "sample_slip.png"


_LOCKED_ENVIRONMENTS = {"prod", "production", "staging", "pilot"}


def production_locked() -> bool:
    """Read at call time, not import time: a test (or an operator) can flip it without a restart."""
    environment = (config.ENVIRONMENT or "").strip().lower()
    return bool(config.IS_PRODUCTION) or environment in _LOCKED_ENVIRONMENTS


def _is_production() -> bool:
    return production_locked()


def _require_dev_mode() -> None:
    """The lockout. Every route on this router runs through it before touching the database."""
    if _is_production():
        raise HTTPException(status_code=404, detail="Not found")


router = APIRouter(prefix="/api/dev", dependencies=[Depends(_require_dev_mode)])


# ---------------------------------------------------------------- helpers
_json = db.json_safe


def _safe_redirect(raw: str | None, fallback: str) -> str:
    """Only a path on this site. A dev tool must not become an open redirect."""
    if raw and raw.startswith("/") and not raw.startswith("//"):
        return raw
    return fallback


def _role_of(profile: dict) -> str:
    if profile["account_type"] == "admin":
        return "ops"
    if profile["account_type"] == "leader":
        return "leader"
    if profile["account_type"] == "staff":
        return "staff"
    if profile.get("is_donor"):
        return "donor"
    if profile.get("is_rider"):
        return "rider"
    return profile["account_type"]


async def _profile(user_id: int) -> dict | None:
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT u.user_id, u.full_name, u.phone, u.account_type, u.is_blocked,
                      EXISTS (SELECT 1 FROM donor d WHERE d.user_id = u.user_id) AS is_donor,
                      EXISTS (SELECT 1 FROM rider r WHERE r.user_id = u.user_id) AS is_rider,
                      hs.hospital_id, h.name AS hospital
                 FROM app_user u
                 LEFT JOIN hospital_staff hs ON hs.user_id = u.user_id
                 LEFT JOIN hospital h ON h.hospital_id = hs.hospital_id
                WHERE u.user_id = %s""", (user_id,))
        return await cur.fetchone()


async def _home_for(profile: dict) -> str:
    """Where this person actually works, so a one-click switch lands on a useful page."""
    role = _role_of(profile)
    fixed = {"ops": "/ops", "leader": "/leader", "staff": "/staff", "rider": "/rider"}
    if role in fixed:
        return fixed[role]
    if role == "donor":
        async with db.pool.connection() as conn:
            cur = await conn.execute(
                """SELECT a.request_id
                     FROM donor_alert a JOIN blood_request r USING (request_id)
                    WHERE a.donor_id = %s AND r.status NOT IN ('closed', 'cancelled')
                    ORDER BY a.request_id DESC LIMIT 1""", (profile["user_id"],))
            row = await cur.fetchone()
        return f"/alert/{row['request_id']}" if row else "/donor"
    return "/request"


# ---------------------------------------------------------------- state
REQUEST_FIELDS = """SELECT r.request_id, r.status, r.blood_group, r.component, r.hospital_id,
                           h.name AS hospital_name, r.tracking_token,
                           (SELECT count(*)::int FROM donor_alert a
                             WHERE a.request_id = r.request_id) AS alerted_count
                      FROM blood_request r JOIN hospital h USING (hospital_id)"""


async def _active_request(conn) -> dict | None:
    """The latest request that is still moving, or the latest one that ever existed."""
    cur = await conn.execute(
        REQUEST_FIELDS + " WHERE r.status NOT IN ('closed', 'cancelled')"
                         " ORDER BY r.request_id DESC LIMIT 1")
    row = await cur.fetchone()
    if row:
        return row
    cur = await conn.execute(REQUEST_FIELDS + " ORDER BY r.request_id DESC LIMIT 1")
    return await cur.fetchone()


async def _trip_of(conn, request_id: int) -> dict | None:
    cur = await conn.execute(
        """SELECT m.mission_id, m.status, (m.checklist_at IS NOT NULL) AS checklist_ok,
                  btrim(m.pickup_code)  AS pickup_code,
                  btrim(m.arrival_code) AS arrival_code,
                  btrim(m.dropoff_code) AS dropoff_code,
                  m.donated_at, m.rest_minutes, m.rider_id,
                  CASE WHEN m.donated_at IS NOT NULL AND m.status IN ('resting', 'returning')
                       THEN greatest(0, ceil(extract(epoch FROM (m.donated_at
                            + make_interval(mins => m.rest_minutes) - now()))))::int
                  END AS rest_remaining_seconds
             FROM mission m
            WHERE m.request_id = %s AND m.status NOT IN ('cancelled', 'failed_screening')
            ORDER BY (m.status = 'completed')::int, m.mission_id DESC
            LIMIT 1""", (request_id,))
    row = await cur.fetchone()
    if not row:
        return None
    return {"trip_id": row["mission_id"], "status": row["status"],
            "checklist_ok": bool(row["checklist_ok"]),
            "pickup_code": row["pickup_code"], "arrival_code": row["arrival_code"],
            "dropoff_code": row["dropoff_code"],
            "rest_remaining_seconds": row["rest_remaining_seconds"]}


async def _staff_persona(conn, active: dict | None) -> dict | None:
    cur = await conn.execute(
        """SELECT hs.user_id, u.full_name, u.phone, hs.hospital_id, h.name AS hospital
             FROM hospital_staff hs
             JOIN app_user u USING (user_id)
             JOIN hospital h USING (hospital_id)
            WHERE NOT u.is_blocked
            ORDER BY hs.user_id""")
    rows = await cur.fetchall()
    if not rows:
        return None
    demo = next((r for r in rows if "demo general" in (r["hospital"] or "").lower()), None)
    if demo and (active is None or active["hospital_id"] == demo["hospital_id"]):
        return demo
    if active is not None:
        same = next((r for r in rows if r["hospital_id"] == active["hospital_id"]), None)
        if same:
            return same
    return rows[0]


async def _donor_persona(conn, active: dict | None) -> tuple[dict | None, int | None, str]:
    """Returns (row, the request whose alert page belongs to them, why this donor was chosen)."""
    if active is not None:
        cur = await conn.execute(
            """SELECT m.donor_id AS user_id, u.full_name, u.phone, d.blood_group
                 FROM mission m
                 JOIN app_user u ON u.user_id = m.donor_id
                 JOIN donor d ON d.user_id = m.donor_id
                WHERE m.request_id = %s AND m.status NOT IN ('cancelled', 'failed_screening')
                ORDER BY m.mission_id DESC LIMIT 1""", (active["request_id"],))
        row = await cur.fetchone()
        if row:
            return row, active["request_id"], f"reserved for request #{active['request_id']}"

    cur = await conn.execute(
        "SELECT request_id FROM blood_request WHERE status = 'searching'"
        " ORDER BY request_id DESC LIMIT 1")
    searching = await cur.fetchone()
    if searching:
        cur = await conn.execute(
            """SELECT a.donor_id AS user_id, u.full_name, u.phone, d.blood_group
                 FROM donor_alert a
                 JOIN app_user u ON u.user_id = a.donor_id
                 JOIN donor d ON d.user_id = a.donor_id
                WHERE a.request_id = %s AND a.response = 'pending' AND NOT u.is_blocked
                ORDER BY a.distance_km ASC LIMIT 1""", (searching["request_id"],))
        row = await cur.fetchone()
        if row:
            return row, searching["request_id"], f"alerted for request #{searching['request_id']}"

    cur = await conn.execute(
        """SELECT d.user_id, u.full_name, u.phone, d.blood_group
             FROM donor d
             JOIN app_user u ON u.user_id = d.user_id
             LEFT JOIN health_verdict v ON v.donor_id = d.user_id
            WHERE d.is_available AND NOT u.is_blocked
              AND (d.next_eligible_date IS NULL OR d.next_eligible_date <= (now() AT TIME ZONE 'Asia/Dhaka')::date)
            ORDER BY (v.verdict = 'can_donate') DESC NULLS LAST,
                     (u.phone_verified_at IS NOT NULL) DESC, d.user_id
            LIMIT 1""")
    row = await cur.fetchone()
    return (row, None, "eligible today") if row else (None, None, "")


async def _rider_persona(conn, active: dict | None) -> tuple[dict | None, int | None]:
    """The rider who belongs to this walkthrough: the one on the active request's mission first,
    then an on-duty rider with nothing in hand (one active trip per rider, BR024)."""
    if active is not None:
        cur = await conn.execute(
            """SELECT m.rider_id AS user_id, u.full_name, u.phone, r.plate_no, m.mission_id
                 FROM mission m
                 JOIN rider r ON r.user_id = m.rider_id
                 JOIN app_user u ON u.user_id = r.user_id
                WHERE m.request_id = %s AND m.rider_id IS NOT NULL
                  AND m.status NOT IN ('completed', 'cancelled', 'failed_screening')
                ORDER BY m.mission_id DESC LIMIT 1""", (active["request_id"],))
        row = await cur.fetchone()
        if row:
            return row, row["mission_id"]
    # one active trip per rider (BR024), so the on-duty rider with nothing in hand is the useful one
    cur = await conn.execute(
        """SELECT r.user_id, u.full_name, u.phone, r.plate_no,
                  EXISTS (SELECT 1 FROM mission m WHERE m.rider_id = r.user_id
                           AND m.status NOT IN ('completed', 'cancelled', 'failed_screening')) AS busy
             FROM rider r JOIN app_user u ON u.user_id = r.user_id
            WHERE r.on_duty AND NOT u.is_blocked
            ORDER BY busy, r.user_id LIMIT 1""")
    row = await cur.fetchone()
    return (row, None) if row else (None, None)


async def _first_of_type(conn, account_type: str) -> dict | None:
    cur = await conn.execute(
        """SELECT user_id, full_name, phone FROM app_user
            WHERE account_type = %s AND NOT is_blocked
            ORDER BY user_id LIMIT 1""", (account_type,))
    return await cur.fetchone()


@router.get("/state")
async def state(br_session: str | None = Cookie(None)):
    """Who is signed in, which database is wired, and the one-click personas it contains."""
    me = await current_user(br_session)
    async with db.pool.connection() as conn:
        cur = await conn.execute("SELECT count(*)::int AS donors FROM donor")
        donors = (await cur.fetchone())["donors"]
        active = await _active_request(conn)

        personas: list[dict] = []
        track_path = f"/track/{active['tracking_token']}" if active else "/request"
        personas.append({"key": "guest", "label": "Family / guest",
                         "sublabel": (f"tracking request #{active['request_id']}" if active
                                      else "signed out, new request"),
                         "user_id": None, "target_path": track_path, "active": me is None})

        staff = await _staff_persona(conn, active)
        if staff:
            personas.append({"key": "staff", "label": staff["full_name"],
                             "sublabel": f"{staff['hospital']} · staff",
                             "user_id": staff["user_id"], "target_path": "/staff",
                             "active": bool(me and me["user_id"] == staff["user_id"])})

        donor, donor_request, donor_why = await _donor_persona(conn, active)
        if donor:
            personas.append({"key": "donor", "label": donor["full_name"],
                             "sublabel": f"{donor['blood_group']} · {donor_why}",
                             "user_id": donor["user_id"],
                             "target_path": f"/alert/{donor_request}" if donor_request else "/donor",
                             "active": bool(me and me["user_id"] == donor["user_id"])})

        rider, rider_mission = await _rider_persona(conn, active)
        if rider:
            personas.append({"key": "rider", "label": rider["full_name"],
                             "sublabel": (f"bike {rider['plate_no']} · trip #{rider_mission}"
                                          if rider_mission else f"bike {rider['plate_no']} · on duty"),
                             "user_id": rider["user_id"], "target_path": "/rider",
                             "active": bool(me and me["user_id"] == rider["user_id"])})

        ops = await _first_of_type(conn, "admin")
        if ops:
            personas.append({"key": "ops", "label": "Ops desk", "sublabel": ops["full_name"],
                             "user_id": ops["user_id"], "target_path": "/ops",
                             "active": bool(me and me["user_id"] == ops["user_id"])})

        leader = await _first_of_type(conn, "leader")
        if leader:
            personas.append({"key": "leader", "label": leader["full_name"],
                             "sublabel": "circle leader",
                             "user_id": leader["user_id"], "target_path": "/leader",
                             "active": bool(me and me["user_id"] == leader["user_id"])})

        trip = await _trip_of(conn, active["request_id"]) if active else None
        cur = await conn.execute(
            """SELECT outbox_id, phone_masked, body, purpose, request_id, round_no, created_at
                 FROM sms_outbox ORDER BY outbox_id DESC LIMIT 5""")
        sms_outbox = await cur.fetchall()

    mission = None
    if active:
        mission = {"request_id": active["request_id"], "status": active["status"],
                   "blood_group": active["blood_group"], "component_type": active["component"],
                   "hospital_name": active["hospital_name"],
                   "track_path": f"/track/{active['tracking_token']}",
                   "alerted_count": active["alerted_count"], "trip": trip}

    user = None
    if me:
        profile = await _profile(me["user_id"])
        user = {"user_id": me["user_id"], "role": _role_of(profile or me),
                "phone": me["phone"], "name": me["full_name"]}

    return _json({"user": user,
                  "db_mode": "pilot" if donors <= PILOT_DONOR_MAX else "demo",
                  "donor_count": donors,
                  "personas": personas,
                  "active_mission": mission,
                  "sms_outbox": sms_outbox,
                  "push_outbox": push.sandbox_outbox(5)})


# ---------------------------------------------------------------- escalation worker
@router.post("/escalation-tick")
async def escalation_tick():
    """Run the 60-second worker now, for a demo that cannot wait. Same lock and same database
    rules as the loop, so clicking twice in a row changes nothing the second time. The fan-out is
    drained before answering: a demo needs the SMS and the push it just caused, not next tick's."""
    counts = await escalation.run_escalation_tick()
    await push.drain()
    return counts


class TestPushBody(BaseModel):
    user_id: int | None = None


@router.post("/test-webpush")
async def test_webpush(body: TestPushBody | None = None, br_session: str | None = Cookie(None)):
    """Send one notification to the signed-in persona (or to any browser-registered donor). This
    registers no subscription; the donor page does that. It proves delivery in sandbox or FCM."""
    user_id = (body.user_id if body else None)
    if user_id is None:
        me = await current_user(br_session)
        if me:
            user_id = me["user_id"]
    if user_id is None:
        async with db.pool.connection() as conn:
            cur = await conn.execute(
                """SELECT user_id FROM device_push_token
                    WHERE is_active ORDER BY last_seen_at DESC LIMIT 1""")
            row = await cur.fetchone()
            user_id = row["user_id"] if row else None
    if user_id is None:
        raise HTTPException(404, {"error": "no_device", "message": "No browser has registered for alerts yet"})
    result = await push.send_to_user(
        user_id, "BloodRide test alert", "If you can see this, browser alerts are working.",
        "/donor", flavors=("donor",), data={"type": "test_webpush"})
    return {"sent": True, "user_id": user_id, **result}


# ---------------------------------------------------------------- one-click sign in
class ImpersonateBody(BaseModel):
    user_id: int | None = None
    redirect_to: str | None = None


@router.post("/impersonate")
async def impersonate(body: ImpersonateBody, response: Response,
                      br_session: str | None = Cookie(None)):
    """Sign in as somebody real, or sign out. One browser, every role, no password typing."""
    if br_session:
        async with db.tx() as conn:
            await conn.execute("DELETE FROM user_session WHERE token = %s", (br_session,))
    if body.user_id is None:
        response.delete_cookie(SESSION_COOKIE, path="/")
        return {"ok": True, "role": "guest",
                "redirect": _safe_redirect(body.redirect_to, "/request")}

    profile = await _profile(body.user_id)
    if not profile or profile["is_blocked"]:
        raise HTTPException(404, {"error": "no_such_user",
                                  "message": "That account does not exist"})
    async with db.tx() as conn:
        cur = await conn.execute("INSERT INTO user_session (user_id) VALUES (%s) RETURNING token",
                                 (body.user_id,))
        token = (await cur.fetchone())["token"]
    _set_session_cookie(response, token)          # http-only, samesite lax, like a password login
    return {"ok": True, "role": _role_of(profile), "user_id": body.user_id,
            "name": profile["full_name"],
            "redirect": _safe_redirect(body.redirect_to, await _home_for(profile))}


# ---------------------------------------------------------------- GPS teleport
# Riders the sandbox has placed. The demo laptop's own location keeps arriving from the rider page and
# would move them off the pickup point, so it is replaced by this position until the database changes.
_GPS_PINS: dict[int, tuple[float, float]] = {}


async def pinned_position(conn, rider_id: int) -> tuple[float, float] | None:
    """The sandbox position for this rider, or None. Always None in production."""
    pin = _GPS_PINS.get(rider_id)
    if pin is None or production_locked():
        return None
    cur = await conn.execute(
        """SELECT 1 FROM rider WHERE user_id = %s
              AND ST_DWithin(last_location, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, 1)""",
        (rider_id, pin[1], pin[0]))
    if await cur.fetchone() is None:          # the database was reset or somebody else wrote it
        del _GPS_PINS[rider_id]
        return None
    return pin


class TeleportBody(BaseModel):
    trip_id: int | None = None                  # a rider's "trip" is one mission row
    target: Literal["pickup", "midway", "hospital"] = "pickup"


@router.post("/teleport-rider")
async def teleport_rider(body: TeleportBody):
    """Put the rider's phone where the geofence needs it, through the real location procedure."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT m.mission_id, m.rider_id, m.request_id, m.status, r.tracking_token,
                      ST_Y(coalesce(m.pickup_location, donor_effective_location(
                             d.home_location, d.current_location, d.current_location_at))::geometry) AS pickup_lat,
                      ST_X(coalesce(m.pickup_location, donor_effective_location(
                             d.home_location, d.current_location, d.current_location_at))::geometry) AS pickup_lng,
                      ST_Y(h.location::geometry) AS hospital_lat,
                      ST_X(h.location::geometry) AS hospital_lng
                 FROM mission m
                 JOIN donor d ON d.user_id = m.donor_id
                 JOIN blood_request r USING (request_id)
                 JOIN hospital h USING (hospital_id)
                WHERE m.rider_id IS NOT NULL
                  AND m.status IN ('en_route', 'at_hospital', 'resting', 'returning')
                  AND (%s::int IS NULL OR m.mission_id = %s::int)
                ORDER BY m.mission_id DESC LIMIT 1""", (body.trip_id, body.trip_id))
        row = await cur.fetchone()
    if not row:
        raise HTTPException(404, {"error": "no_active_trip",
                                  "message": "No rider has an open trip right now"})

    lat, lng = float(row["pickup_lat"]), float(row["pickup_lng"])
    if body.target == "hospital":
        lat, lng = float(row["hospital_lat"]), float(row["hospital_lng"])
    elif body.target == "midway":
        lat = round((lat + float(row["hospital_lat"])) / 2, 6)
        lng = round((lng + float(row["hospital_lng"])) / 2, 6)

    try:
        async with db.tx() as conn:
            # exactly what POST /api/rider/me/location calls: the rider row plus its live_board NOTIFY
            await conn.execute("CALL set_rider_location(%s::int, %s, %s, NULL)",
                               (row["rider_id"], lat, lng))
    except HTTPException as exc:
        raise HTTPException(409, {"error": "not_on_a_trip",
                                  "message": "That trip is no longer open for tracking"}) from exc
    _GPS_PINS[row["rider_id"]] = (lat, lng)
    events.broadcaster.publish(str(row["request_id"]))     # in-process fan-out, same tick

    return {"ok": True, "trip_id": row["mission_id"], "target": body.target,
            "lat": lat, "lng": lng, "request_id": row["request_id"],
            "track_path": f"/track/{row['tracking_token']}"}


# ---------------------------------------------------------------- rest timer
class FastForwardBody(BaseModel):
    request_id: int | None = None


@router.post("/fast-forward-rest")
async def fast_forward_rest(body: FastForwardBody):
    """Wind the 20-minute rest back, on the column the BR030 check actually reads."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT mission_id, request_id, status, rest_minutes
                 FROM mission
                WHERE donated_at IS NOT NULL
                  AND status IN ('resting', 'returning')
                  AND (%s::int IS NULL OR request_id = %s::int)
                ORDER BY mission_id DESC LIMIT 1""", (body.request_id, body.request_id))
        row = await cur.fetchone()
    if not row:
        raise HTTPException(404, {"error": "no_active_donation",
                                  "message": "Nobody is inside the post-donation rest window"})

    async with db.tx() as conn:
        cur = await conn.execute(
            """UPDATE mission
                  SET donated_at = now() - make_interval(mins => rest_minutes + 1)
                WHERE mission_id = %s
                RETURNING donated_at, rest_minutes""", (row["mission_id"],))
        updated = await cur.fetchone()
    return {"ok": True, "trip_id": row["mission_id"], "request_id": row["request_id"],
            "status": row["status"], "donated_at": updated["donated_at"],
            "rest_minutes": updated["rest_minutes"], "rest_remaining_seconds": 0}


# ---------------------------------------------------------------- sample slip
@router.get("/sample-slip")
async def sample_slip():
    """A synthetic requisition slip, for one click on /request in development.

    A unique trailer is appended to the bytes because `requisition_slip.image_hash` is UNIQUE: the
    same picture may not create two requests, and a walkthrough is run more than once. Decoders stop
    at the image end marker, so the picture is unchanged.
    """
    data = SAMPLE_SLIP.read_bytes()
    marker = f"\nBR-DEV-SAMPLE {uuid.uuid4().hex}\n".encode()
    return Response(content=data + marker, media_type="image/png",
                    headers={"Cache-Control": "no-store"})
