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
    return hashlib.sha256(code.strip().encode()).hexdigest()


def mask_phone(phone: str) -> str:
    """01711***111: enough for an operator to recognise the number in a log, not enough to dial."""
    phone = (phone or "").strip()
    if len(phone) <= 6:
        return "***"
    return f"{phone[:5]}***{phone[-3:]}"


def dev_otp_allowed(environment: str | None = None, debug_flag: bool | None = None) -> bool:
    """The one place that decides whether a code may be echoed back to the caller."""
    env = (config.ENVIRONMENT if environment is None else environment or "").strip().lower()
    flag = config.SMS_DEBUG_RETURN_OTP if debug_flag is None else bool(debug_flag)
    return env != "production" and flag


def provider() -> str:
    return config.SMS_PROVIDER if config.SMS_PROVIDER in (
        "sandbox", "ssl_wireless", "bulksmsbd") else "sandbox"


async def _send_sandbox(phone: str, text: str, purpose: str) -> dict:
    log.info("[sms:sandbox] %s -> %s (purpose=%s, %s chars, not sent)",
             purpose, mask_phone(phone), purpose, len(text))
    return {"sent": True, "provider": "sandbox"}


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
    # sandbox, or a live provider with no credentials yet: behave like a sandbox and say so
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
