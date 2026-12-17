"""The signed-in donor's dashboard: profile, settings, location, donation history, "I donated
elsewhere", who saw my number, alerts, and the alert channels. Owner: the donor builder.
Everything under /api/me works on the account in the session cookie.
"""
import base64
import binascii
import json
from datetime import date, datetime
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import db, notify
from ..auth import any_user, donor_user

_DHAKA_TZ = ZoneInfo("Asia/Dhaka")

router = APIRouter(prefix="/api")


class PushSubscription(BaseModel):
    endpoint: str
    keys: dict


class Settings(BaseModel):
    """Only the fields that are sent are changed."""
    is_available: bool | None = None
    community_id: int | None = None
    invite_code: str | None = None
    clear_community: bool = False
    quiet_hours: str | None = None          # '22:00-07:00', or "" to clear
    max_km: float | None = None
    alerts_per_week: int | None = None
    sex: str | None = None
    pickup_landmark: str | None = None


class HealthAnswers(BaseModel):
    """The keys the donor said yes to. Used for one moment and thrown away: only the verdict is stored."""
    yes: list[str] = []


class SelfReport(BaseModel):
    donated_on: date


class Location(BaseModel):
    lat: float
    lng: float


def _json(data):
    return json.loads(json.dumps(data, default=str))         # dates and numerics as text


async def _donor_exists(conn, donor_id: int) -> None:
    cur = await conn.execute("SELECT 1 FROM donor WHERE user_id = %s", (donor_id,))
    if not await cur.fetchone():
        raise HTTPException(404, {"error": "donor_not_found", "message": "Unknown donor"})


@router.get("/push/public-key")
async def push_public_key():
    return {"public_key": notify.vapid_public_key()}


@router.get("/health/questions")
async def health_questions():
    """The questionnaire itself. The questions live in a table, so a blood bank's form can be
    matched without a code change. The answers are never stored, only the verdict."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            "SELECT q_key, question, sort FROM health_question WHERE active ORDER BY sort")
        return _json(await cur.fetchall())


@router.get("/communities")
async def communities():
    """The circles a donor can belong to, and a family can aim a request at."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            "SELECT community_id, name, kind, join_policy, email_domain FROM community ORDER BY kind, name")
        return _json(await cur.fetchall())


@router.get("/me/profile")
async def my_profile(user: dict = Depends(donor_user)):
    """Everything the donor's page shows: group, circle, verdict, limits, counts."""
    return await donor_profile(user["user_id"])


async def donor_profile(donor_id: int):
    """Everything the dashboard shows at the top and in Settings."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT d.user_id AS donor_id, u.full_name, u.phone, d.blood_group, u.community_id,
                      c.name AS community, c.kind AS community_kind,
                      d.is_available, d.next_eligible_date, d.current_location_at, u.created_at AS member_since,
                      d.sex, d.pickup_landmark,
                      (SELECT max(donated_on) FROM donation WHERE donor_id = d.user_id) AS last_donated,
                      (SELECT count(*) FROM donation WHERE donor_id = d.user_id) AS donations,
                      d.quiet_hours, d.max_km, d.alerts_per_week,
                      hv.verdict AS health_verdict, hv.wait_until AS can_donate_from,
                      (SELECT count(*) FROM referral WHERE inviter_id = d.user_id) AS invites_joined,
                      EXISTS (SELECT 1 FROM notification_channel n WHERE n.user_id = d.user_id
                              AND n.channel_type = 'web_push' AND n.is_active)
                      OR EXISTS (SELECT 1 FROM device_push_token t WHERE t.user_id = d.user_id
                              AND t.platform = 'webpush' AND t.is_active) AS web_push,
                      EXISTS (SELECT 1 FROM notification_channel n WHERE n.user_id = d.user_id
                              AND n.channel_type = 'telegram' AND n.is_active) AS telegram
                 FROM donor d
                 JOIN app_user u USING (user_id)
                 LEFT JOIN community c USING (community_id)
                 LEFT JOIN health_verdict hv ON hv.donor_id = d.user_id
                WHERE d.user_id = %s""", (donor_id,))
        row = await cur.fetchone()
    if not row:
        raise HTTPException(404, {"error": "donor_not_found", "message": "Unknown donor"})
    return _json(row)


@router.post("/me/settings")
async def update_settings(body: Settings, user: dict = Depends(donor_user)):
    donor_id = user["user_id"]
    """Availability (unavailable donors are never alerted, trg_check_donor_eligibility), showing the number
    and which circle they belong to. There is no "show my number": that feature is gone."""
    async with db.tx() as conn:
        await _donor_exists(conn, donor_id)
        if body.is_available is not None:
            await conn.execute("UPDATE donor SET is_available = %s WHERE user_id = %s", (body.is_available, donor_id))
        if body.quiet_hours is not None:
            await conn.execute("UPDATE donor SET quiet_hours = %s WHERE user_id = %s",
                               (body.quiet_hours.strip() or None, donor_id))
        if body.max_km is not None:
            if not 1 <= body.max_km <= 60:
                raise HTTPException(422, {"error": "bad_km", "message": "Pick a distance between 1 and 60 km"})
            await conn.execute("UPDATE donor SET max_km = %s WHERE user_id = %s", (body.max_km, donor_id))
        if body.alerts_per_week is not None:
            if not 1 <= body.alerts_per_week <= 50:
                raise HTTPException(422, {"error": "bad_cap", "message": "Between 1 and 50 alerts a week"})
            await conn.execute("UPDATE donor SET alerts_per_week = %s WHERE user_id = %s",
                               (body.alerts_per_week, donor_id))
        if body.sex is not None:
            if body.sex not in ("male", "female"):
                raise HTTPException(422, {"error": "bad_sex", "message": "Sex must be male or female"})
            await conn.execute("UPDATE donor SET sex = %s WHERE user_id = %s", (body.sex, donor_id))
        if body.pickup_landmark is not None:
            landmark = body.pickup_landmark.strip()[:120] or None
            await conn.execute("UPDATE donor SET pickup_landmark = %s WHERE user_id = %s", (landmark, donor_id))
        if body.clear_community:
            await conn.execute("UPDATE app_user SET community_id = NULL WHERE user_id = %s", (donor_id,))
        elif body.community_id is not None:
            cur = await conn.execute(
                "SELECT community_id, join_policy FROM community WHERE community_id = %s",
                (body.community_id,))
            comm = await cur.fetchone()
            if not comm:
                raise HTTPException(404, {"error": "circle_not_found", "message": "Unknown circle"})
            code_clean = (body.invite_code or "").strip().upper()
            if comm["join_policy"] == "open":
                await conn.execute("UPDATE app_user SET community_id = %s WHERE user_id = %s",
                                   (body.community_id, donor_id))
                await conn.execute("""INSERT INTO community_member (community_id, user_id, proven_by)
                                      VALUES (%s, %s, 'leader') ON CONFLICT DO NOTHING""",
                                   (body.community_id, donor_id))
            elif code_clean:
                cur = await conn.execute(
                    """UPDATE community_invite
                          SET uses_left = uses_left - 1
                        WHERE code = %s
                          AND community_id = %s
                          AND kind = 'member'
                          AND (expires_at IS NULL OR expires_at > now())
                          AND (uses_left IS NULL OR uses_left > 0)
                       RETURNING created_by""",
                    (code_clean, body.community_id))
                inv = await cur.fetchone()
                if not inv:
                    raise HTTPException(422, {"error": "invite_bad",
                                              "message": "That invite code is not valid for this circle"})
                await conn.execute("UPDATE app_user SET community_id = %s WHERE user_id = %s",
                                   (body.community_id, donor_id))
                await conn.execute("""INSERT INTO community_member (community_id, user_id, proven_by)
                                      VALUES (%s, %s, 'invite_code') ON CONFLICT DO NOTHING""",
                                   (body.community_id, donor_id))
                if inv["created_by"] and inv["created_by"] != donor_id:
                    await conn.execute(
                        "INSERT INTO referral (invitee_id, inviter_id, community_id) VALUES (%s, %s, %s) ON CONFLICT DO NOTHING",
                        (donor_id, inv["created_by"], body.community_id))
        elif (body.invite_code or "").strip():
            code_clean = (body.invite_code or "").strip().upper()
            cur = await conn.execute(
                """UPDATE community_invite
                      SET uses_left = uses_left - 1
                    WHERE code = %s
                      AND kind = 'member'
                      AND (expires_at IS NULL OR expires_at > now())
                      AND (uses_left IS NULL OR uses_left > 0)
                   RETURNING community_id, created_by""",
                (code_clean,))
            inv = await cur.fetchone()
            if not inv:
                raise HTTPException(422, {"error": "invite_bad", "message": "That invite code is not valid"})
            await conn.execute("UPDATE app_user SET community_id = %s WHERE user_id = %s",
                               (inv["community_id"], donor_id))
            await conn.execute("""INSERT INTO community_member (community_id, user_id, proven_by)
                                  VALUES (%s, %s, 'invite_code') ON CONFLICT DO NOTHING""",
                               (inv["community_id"], donor_id))
            if inv["created_by"] and inv["created_by"] != donor_id:
                await conn.execute(
                    "INSERT INTO referral (invitee_id, inviter_id, community_id) VALUES (%s, %s, %s) ON CONFLICT DO NOTHING",
                    (donor_id, inv["created_by"], inv["community_id"]))
    return await donor_profile(donor_id)


@router.post("/me/location")
async def update_location(body: Location, user: dict = Depends(donor_user)):
    """Move the home-area pin (used for the distance search)."""
    if not (20.5 <= body.lat <= 26.7 and 88.0 <= body.lng <= 92.7):
        raise HTTPException(422, {"error": "bad_location", "message": "That location is outside Bangladesh"})
    async with db.tx() as conn:
        await conn.execute("UPDATE donor SET home_location = ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography"
                           " WHERE user_id = %s", (body.lng, body.lat, user["user_id"]))
    return {"saved": True}


@router.post("/me/current-location")
async def update_current_location(body: Location, user: dict = Depends(donor_user)):
    """Fresh location asked when the site opens: rounded to ~200 m in DB and valid for 6 hours."""
    if not (20.5 <= body.lat <= 26.7 and 88.0 <= body.lng <= 92.7):
        raise HTTPException(422, {"error": "bad_location", "message": "That location is outside Bangladesh"})
    async with db.tx() as conn:
        cur = await conn.execute(
            "CALL update_donor_current_location(%s::int, %s::double precision, %s::double precision, NULL, NULL)",
            (user["user_id"], body.lat, body.lng))
        row = await cur.fetchone()
    return {"saved": True, "rounded_lat": row["p_rounded_lat"], "rounded_lng": row["p_rounded_lng"], "ttl_hours": 6}


@router.get("/me/history")
async def donor_history(user: dict = Depends(donor_user)):
    """Donations and the next eligible date."""
    donor_id = user["user_id"]
    """Donations (through BloodRide or reported) and the requests this donor accepted."""
    async with db.pool.connection() as conn:
        await _donor_exists(conn, donor_id)
        cur = await conn.execute(
            """SELECT dn.donation_id, dn.donated_on, dn.source, h.name AS hospital, r.blood_group
                 FROM donation dn
                 LEFT JOIN mission m USING (mission_id)
                 LEFT JOIN blood_request r ON r.request_id = m.request_id
                 LEFT JOIN hospital h ON h.hospital_id = r.hospital_id
                WHERE dn.donor_id = %s
                ORDER BY dn.donated_on DESC, dn.donation_id DESC""", (donor_id,))
        donations = await cur.fetchall()
        cur = await conn.execute(
            """SELECT m.mission_id, m.status, m.created_at, h.name AS hospital, r.blood_group
                 FROM mission m
                 JOIN blood_request r USING (request_id)
                 JOIN hospital h USING (hospital_id)
                WHERE m.donor_id = %s
                ORDER BY m.created_at DESC""", (donor_id,))
        missions = await cur.fetchall()
    return _json({"donations": donations, "missions": missions})


@router.post("/me/donations", status_code=201)
async def report_donation(body: SelfReport, user: dict = Depends(donor_user)):
    donor_id = user["user_id"]
    """'I donated elsewhere': a self-reported donation. trg_set_next_eligible starts the 90-day wait."""
    today = datetime.now(_DHAKA_TZ).date()
    if body.donated_on > today:
        raise HTTPException(422, {"error": "bad_date", "message": "The donation date can’t be in the future"})
    if (today - body.donated_on).days > 365:
        raise HTTPException(422, {"error": "bad_date", "message": "Only donations from the last 12 months are needed"})
    async with db.tx() as conn:
        await _donor_exists(conn, donor_id)
        cur = await conn.execute("SELECT 1 FROM donation WHERE donor_id = %s AND donated_on = %s",
                                 (donor_id, body.donated_on))
        if await cur.fetchone():
            raise HTTPException(409, {"error": "already_recorded", "message": "A donation on that day is already recorded"})
        await conn.execute(
            "INSERT INTO donation (donor_id, donated_on, source) VALUES (%s, %s, 'self_reported')",
            (donor_id, body.donated_on))
    return await donor_profile(donor_id)


@router.post("/me/health")
async def answer_health(body: HealthAnswers, user: dict = Depends(donor_user)):
    """The questionnaire. The answers arrive, the verdict is computed in the database, and only the
    verdict is kept. A donor who may not donate cannot accept an alert (accept_request, BR020)."""
    async with db.tx() as conn:
        cur = await conn.execute("CALL set_health_verdict(%s::int, %s::text[], NULL)",
                                 (user["user_id"], body.yes))
        row = await cur.fetchone()
    return {"verdict": row["p_verdict"]}


def _b64url_decode(raw: str) -> bytes:
    padding = "=" * (-len(raw) % 4)
    return base64.urlsafe_b64decode(raw + padding)


def _validate_webpush_subscription(sub: PushSubscription) -> None:
    parsed = urlparse((sub.endpoint or "").strip())
    if parsed.scheme != "https" or not parsed.netloc or len(sub.endpoint) > 2048:
        raise HTTPException(422, {"error": "bad_subscription", "message": "Push endpoint must be an https URL"})
    keys = sub.keys or {}
    try:
        p256dh = _b64url_decode(str(keys.get("p256dh") or ""))
        auth = _b64url_decode(str(keys.get("auth") or ""))
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(422, {"error": "bad_subscription", "message": "Invalid web push keys"}) from exc
    if len(p256dh) != 65 or p256dh[0] != 0x04 or len(auth) != 16:
        raise HTTPException(422, {"error": "bad_subscription", "message": "Invalid web push key lengths"})


@router.post("/me/webpush", status_code=201)
async def save_push_subscription(sub: PushSubscription, user: dict = Depends(any_user)):
    """Donors get alerts here; staff get 'new request to approve' here."""
    _validate_webpush_subscription(sub)
    donor_id = user["user_id"]
    async with db.tx() as conn:
        await conn.execute(
            """INSERT INTO notification_channel (user_id, channel_type, address)
               VALUES (%s, 'web_push', %s) ON CONFLICT DO NOTHING""",
            (donor_id, json.dumps(sub.model_dump(), sort_keys=True)))
    return {"saved": True}


@router.get("/me/telegram")
async def telegram_link(user: dict = Depends(donor_user)):
    return {"enabled": notify.telegram_enabled(), "link": notify.telegram_link(user["user_id"])}


@router.get("/me/alerts")
async def donor_alerts(user: dict = Depends(donor_user)):
    """The donor's inbox, newest first. Works without push or Telegram."""
    donor_id = user["user_id"]
    """The donor's inbox: works even when no push or Telegram is set up."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT a.request_id, a.distance_km, a.response, a.sent_at, a.seen_at,
                      r.blood_group, r.urgency, r.needed_by, r.status AS request_status, h.name AS hospital
                 FROM donor_alert a JOIN blood_request r USING (request_id) JOIN hospital h USING (hospital_id)
                WHERE a.donor_id = %s ORDER BY a.sent_at DESC LIMIT 20""", (donor_id,))
        return _json(await cur.fetchall())


# ---------------------------------------------------------------
# After the donation (phase 1, slice 5): certificate, attendance letter, next-day check-in.
# ---------------------------------------------------------------
@router.get("/me/certificates")
async def my_certificates(user: dict = Depends(donor_user)):
    """Every donation through BloodRide, newest first."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT donation_id, donated_on, hospital, hospital_address, mission_id,
                      check_in_feeling, checked_in_at
                 FROM v_certificate WHERE donor_id = %s ORDER BY donated_on DESC""",
            (user["user_id"],))
        return _json(await cur.fetchall())


@router.get("/me/certificates/{donation_id}")
async def certificate(donation_id: int, user: dict = Depends(donor_user)):
    """One certificate, with the hospital and the date."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            "SELECT * FROM v_certificate WHERE donation_id = %s AND donor_id = %s",
            (donation_id, user["user_id"]))
        row = await cur.fetchone()
    if not row:
        raise HTTPException(404, {"error": "not_found", "message": "No such donation"})
    return _json(row)


@router.post("/me/check-in/{donation_id}")
async def record_check_in(donation_id: int, body: dict, user: dict = Depends(donor_user)):
    """How the donor felt the next day. Only 'unwell' reaches a human."""
    feeling = (body.get("feeling") or "").strip()
    if feeling not in ("fine", "unwell"):
        raise HTTPException(422, {"error": "bad_feeling", "message": "Say how you felt: fine or unwell"})
    async with db.tx() as conn:
        try:
            cur = await conn.execute("CALL record_check_in(%s::int, %s::int, %s, %s, NULL)",
                                     (donation_id, user["user_id"], feeling, None))
            row = await cur.fetchone()
        except Exception as exc:                              # noqa: BLE001 - mapped below
            if getattr(exc, "sqlstate", None) == "BR034":
                raise HTTPException(404, {"error": "not_found",
                                          "message": "That donation is not yours"}) from exc
            raise
    return {"check_in_id": row["p_check_in_id"], "feeling": feeling}
