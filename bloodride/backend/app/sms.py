"""SMS one-time codes, with a provider that can be swapped without touching a route.

Providers (SMS_PROVIDER):
  sandbox      nothing leaves the machine. In development the code is returned in the API response
               so the pilot works without an SMS account; in production it never is.
  ssl_wireless Bangladesh SSL Wireless (api_token + sid).
  bulksmsbd    Bangladesh BulkSMSBD (api_key + senderid).

The code itself is generated here with `secrets`, and only its SHA-256 digest reaches the database.
The issuing rules (5-minute life, 60-second resend cooldown, 5-attempt lockout) live in
db/migrations/0016_production_pilot_hardening.sql, so a second endpoint cannot forget them.
"""
from __future__ import annotations

import hashlib
import hmac
import logging
import secrets
import uuid

import httpx

from . import config, db

log = logging.getLogger("bloodride.sms")

PURPOSES = ("verify_phone", "login", "password_reset")


def generate_code() -> str:
    """A cryptographically secure 6-digit code. secrets, not random: random is predictable."""
    return f"{secrets.randbelow(1_000_000):06d}"


def code_hash(code: str) -> str:
    """A peppered digest, never a bare SHA-256 of a six-digit number.

    A six-digit space is one million values, so an unsalted digest is reversible with a lookup table
    in a second. The pepper lives in SESSION_SECRET. Both the issuing call and the verifying call go
    through this function, and 0016's issue_phone_otp / verify_phone_otp only ever compare the two
    strings, so nothing in the database had to change (AUDIT 10A P3-17).
    """
    pepper = (config.SESSION_SECRET or "").encode()
    return hmac.new(pepper, code.strip().encode(), hashlib.sha256).hexdigest()


def mask_phone(phone: str) -> str:
    """0171****678: the operator's four-digit prefix and the last three, nothing to dial.

    The old 01711***111 left five digits and only hid three (AUDIT 10A P3-1).
    """
    phone = (phone or "").strip()
    if len(phone) < 10:
        return "***"
    return f"{phone[:4]}****{phone[-3:]}"


def dev_otp_allowed(environment: str | None = None, debug_flag: bool | None = None) -> bool:
    """The one place that decides whether a code may be echoed back to the caller."""
    env = (config.ENVIRONMENT if environment is None else environment or "").strip().lower()
    flag = config.SMS_DEBUG_RETURN_OTP if debug_flag is None else bool(debug_flag)
    return env != "production" and flag


def provider() -> str:
    """sandbox, ssl_wireless, bulksmsbd, or invalid. An unrecognised name is NOT sandbox: a typo in
    SMS_PROVIDER has to show up in /api/health instead of silently sending nothing (AUDIT 10A P1-3)."""
    if config.SMS_PROVIDER in config.SMS_PROVIDERS:
        return config.SMS_PROVIDER
    return "invalid"


def configured() -> bool:
    """Can this process actually deliver an SMS right now?"""
    name = provider()
    if name == "ssl_wireless":
        return bool(config.SSLWIRELESS_API_TOKEN and config.SSLWIRELESS_SID)
    if name == "bulksmsbd":
        return bool(config.BULKSMSBD_API_KEY)
    if name == "sandbox":
        return not config.IS_PRODUCTION
    return False


def _misconfigured() -> dict:
    """What a caller gets when nothing left the server. Never {"sent": true}."""
    log.error("[sms] SMS_PROVIDER=%r cannot deliver in this environment", config.SMS_PROVIDER)
    return {"sent": False, "provider": provider(), "error": "sms_provider_misconfigured"}


async def _send_sandbox(phone: str, text: str, purpose: str) -> dict:
    log.info("[sms:sandbox] %s -> %s (purpose=%s, %s chars, not sent)",
             purpose, mask_phone(phone), purpose, len(text))
    return {"sent": True, "provider": "sandbox"}


# ---------------------------------------------------------------- donor alert SMS
# The one SMS a donor gets besides an OTP: a single segment naming the group, the hospital and a
# link that opens the alert page. It goes to the donor's own phone and is never returned by any
# endpoint. In sandbox mode the text is kept in sms_outbox so a test and the dev drawer can inspect
# the deep link; a verification code is deliberately never written there.
def alert_text(blood_group: str, hospital: str, request_id: int) -> str:
    """One GSM segment (160 characters), the deep link last so it stays tappable."""
    tail = f". Tap: {config.PUBLIC_BASE_URL}/alert/{request_id}"
    head = f"BloodRide: {blood_group} needed at "
    room = 160 - len(head) - len(tail)
    name = (hospital or "the hospital").strip()
    if len(name) > max(4, room):
        name = name[:max(4, room) - 1].rstrip() + "\u2026"
    return f"{head}{name}{tail}"


async def _record_outbox(phone: str, text: str, request_id: int, round_no: int) -> None:
    async with db.tx() as conn:
        await conn.execute(
            """INSERT INTO sms_outbox (phone_masked, body, purpose, request_id, round_no)
               VALUES (%s, %s, 'donor_alert', %s, %s)""",
            (mask_phone(phone), text, request_id, round_no))


async def send_alert(phone: str, text: str, request_id: int, round_no: int) -> dict:
    """Deliver one donor alert, or record it when there is no live carrier. Never raises."""
    name = provider()
    try:
        if name == "ssl_wireless" and config.SSLWIRELESS_API_TOKEN and config.SSLWIRELESS_SID:
            return await _send_ssl_wireless(phone, text, "donor_alert")
        if name == "bulksmsbd" and config.BULKSMSBD_API_KEY:
            return await _send_bulksmsbd(phone, text, "donor_alert")
    except httpx.HTTPError as exc:
        log.warning("[sms:%s] %s network error: %s", name, mask_phone(phone), exc)
        return {"sent": False, "provider": name, "error": "sms_provider_unreachable"}
    if name == "invalid" or (name != "sandbox" and config.IS_PRODUCTION):
        return _misconfigured()
    result = await _send_sandbox(phone, text, "donor_alert")
    await _record_outbox(phone, text, request_id, round_no)
    return result


async def alert_round(request_id: int, round_no: int) -> int:
    """SMS the donors alerted in exactly this round. A repeat tick inserts no new donor_alert rows,
    so the same donor is never texted twice for the same round. Returns how many were sent."""
    try:
        async with db.pool.connection() as conn:
            cur = await conn.execute(
                """SELECT u.phone, r.blood_group, h.name AS hospital
                     FROM donor_alert a
                     JOIN app_user u ON u.user_id = a.donor_id
                     JOIN blood_request r USING (request_id)
                     JOIN hospital h USING (hospital_id)
                    WHERE a.request_id = %s AND a.round_no = %s
                    ORDER BY a.donor_id""",
                (request_id, round_no))
            rows = await cur.fetchall()
        sent = 0
        for row in rows:
            text = alert_text(row["blood_group"], row["hospital"], request_id)
            result = await send_alert(row["phone"], text, request_id, round_no)
            sent += bool(result.get("sent"))
        return sent
    except Exception as exc:                      # an SMS never breaks a request
        log.warning("[sms] request %s round %s failed: %s", request_id, round_no, exc)
        return 0


async def _send_ssl_wireless(phone: str, text: str, purpose: str) -> dict:
    payload = {
        "api_token": config.SSLWIRELESS_API_TOKEN,
        "sid": config.SSLWIRELESS_SID,
        "msisdn": phone,
        "sms": text,
        "csms_id": uuid.uuid4().hex,
    }
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.post(config.SSLWIRELESS_API_URL, json=payload)
    body = response.text[:200]
    sent = response.status_code == 200 and "SUCCESS" in body.upper()
    if not sent:
        log.warning("[sms:ssl_wireless] %s failed: %s %s", mask_phone(phone), response.status_code, body)
    return {"sent": sent, "provider": "ssl_wireless", "status": response.status_code}


async def _send_bulksmsbd(phone: str, text: str, purpose: str) -> dict:
    payload = {
        "api_key": config.BULKSMSBD_API_KEY,
        "type": "text",
        "number": phone,
        "senderid": config.BULKSMSBD_SENDER_ID,
        "message": text,
    }
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.post(config.BULKSMSBD_API_URL, data=payload)
    body = response.text[:200]
    sent = response.status_code == 200 and '"response_code":202' in body.replace(" ", "")
    if not sent:
        log.warning("[sms:bulksmsbd] %s failed: %s %s", mask_phone(phone), response.status_code, body)
    return {"sent": sent, "provider": "bulksmsbd", "status": response.status_code}


async def dispatch(phone: str, code: str, purpose: str) -> dict:
    """Send one code. Never raises: the row is already stored, and a carrier outage must not turn
    a family's page into a 500. The caller reports `sent: false` instead."""
    text = (f"BloodRide: your verification code is {code}. "
            f"It expires in {max(1, config.OTP_TTL_SECONDS // 60)} minutes. Never share it.")
    name = provider()
    try:
        if name == "ssl_wireless" and config.SSLWIRELESS_API_TOKEN and config.SSLWIRELESS_SID:
            return await _send_ssl_wireless(phone, text, purpose)
        if name == "bulksmsbd" and config.BULKSMSBD_API_KEY:
            return await _send_bulksmsbd(phone, text, purpose)
    except httpx.HTTPError as exc:
        log.warning("[sms:%s] %s network error: %s", name, mask_phone(phone), exc)
        return {"sent": False, "provider": name, "error": "sms_provider_unreachable"}
    if name == "invalid" or (name != "sandbox" and config.IS_PRODUCTION):
        # In production a missing carrier is an outage that must be visible, not a fake success.
        return _misconfigured()
    # sandbox, or a live provider with no credentials in development: behave like a sandbox and say so
    return await _send_sandbox(phone, text, purpose)


def _cooldown_result(row: dict) -> dict:
    return {
        "sent": False,
        "cooldown": True,
        "retry_after": int(row["retry_after"] or 0),
        "expires_in_seconds": 0,
        "provider": provider(),
    }


async def request_otp(phone: str, purpose: str) -> dict:
    """Store a new code for this phone and purpose, then dispatch it.

    Returns the shape the endpoint answers with; `dev_otp` is added by the route only when
    dev_otp_allowed() says so, so this module never has to know about HTTP or environments.
    """
    if purpose not in PURPOSES:
        raise ValueError(f"unknown purpose {purpose!r}")
    code = generate_code()
    async with db.tx() as conn:
        cur = await conn.execute(
            "SELECT * FROM issue_phone_otp(%s, %s, %s, %s, %s)",
            (phone, purpose, code_hash(code), config.OTP_TTL_SECONDS, config.OTP_RESEND_SECONDS))
        row = await cur.fetchone()
    if not row or row["otp_id"] is None:
        return _cooldown_result(row or {"retry_after": config.OTP_RESEND_SECONDS})

    delivery = await dispatch(phone, code, purpose)
    return {
        "sent": bool(delivery.get("sent")),
        "cooldown": False,
        "retry_after": 0,
        "expires_in_seconds": config.OTP_TTL_SECONDS,
        "resend_in_seconds": config.OTP_RESEND_SECONDS,
        "provider": delivery.get("provider", provider()),
        "error": delivery.get("error"),
        "phone": mask_phone(phone),
        "otp_id": row["otp_id"],
        "_code": code,                    # private: the route pops this before answering
    }


async def verify_otp(phone: str, purpose: str, code: str) -> dict:
    """Check a code against the database rule. Keys: verified, locked, attempts, user_id."""
    async with db.tx() as conn:
        cur = await conn.execute(
            "SELECT * FROM verify_phone_otp(%s, %s, %s)",
            (phone, purpose, code_hash(code)))
        row = await cur.fetchone()
    return {
        "verified": bool(row["verified"]),
        "locked": bool(row["locked"]),
        "attempts": int(row["attempts"] or 0),
        "user_id": row["user_id"],
    }
