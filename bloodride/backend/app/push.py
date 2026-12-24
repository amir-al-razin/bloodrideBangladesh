"""Push delivery: Firebase Cloud Messaging for the Android apps and Web Push for the browser.

PUSH_PROVIDER:
  sandbox  record a structured delivery event in the log and say how many tokens would receive it.
           This is the default so a demo needs no Firebase project.
  fcm      real FCM HTTP v1 delivery. Needs FCM_PROJECT_ID and FCM_SERVICE_ACCOUNT_JSON (a path to
           the service account JSON). The OAuth2 assertion is signed with `cryptography`, which the
           web-push dependency already brings in, so there is no extra SDK to install.

Every send path is fire-and-forget: push.schedule(...) is called after the database transaction has
committed, and a push failure is logged, never raised. A family's request must not fail because
Google is slow.
"""
from __future__ import annotations

import asyncio
import base64
import binascii
import json
import logging
import time
from pathlib import Path
from urllib.parse import urlparse

import httpx
from fastapi import HTTPException
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding

from . import config, db, vapid

log = logging.getLogger("bloodride.push")

_bg: set[asyncio.Task] = set()
_FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging"
_access_cache: dict[str, tuple[str, float]] = {}

# The sandbox provider sends nothing external, so every would-be delivery is recorded here for the
# dev drawer and for tests. Bounded: a long demo must not grow memory without a limit.
_SANDBOX_MAX = 50
_sandbox_outbox: list[dict] = []


def sandbox_outbox(limit: int = 10) -> list[dict]:
    return list(_sandbox_outbox[-limit:])


def reset_sandbox_outbox() -> None:
    """Tests start from an empty outbox, the same way conftest clears the rate limiter."""
    _sandbox_outbox.clear()


def _record_sandbox(entry: dict) -> None:
    _sandbox_outbox.append(entry)
    if len(_sandbox_outbox) > _SANDBOX_MAX:
        del _sandbox_outbox[:_SANDBOX_MAX // 2]


def provider() -> str:
    """fcm, sandbox, or invalid. An unrecognised name is NOT quietly treated as a working provider:
    a typo in PUSH_PROVIDER must be visible in /api/health, not silently drop every notification."""
    if config.PUSH_PROVIDER == "fcm":
        return "fcm"
    if config.PUSH_PROVIDER == "sandbox":
        return "sandbox"
    return "invalid"


def configured() -> bool:
    """Can this process actually deliver a push right now? A sandbox cannot in production."""
    name = provider()
    if name == "fcm":
        return bool(
            config.FCM_PROJECT_ID
            and config.FCM_SERVICE_ACCOUNT_JSON
            and Path(config.FCM_SERVICE_ACCOUNT_JSON).is_file()
        )
    if name == "sandbox":
        return not config.IS_PRODUCTION
    return False


# A browser endpoint and an app token are cheap to create, so an account could pile them up. The
# oldest are deactivated (never deleted: the history is how a duplicate is diagnosed).
_TOKEN_CAPS = ((("webpush", "web"), 5), (("android", "ios"), 10))


async def _cap_tokens(conn, user_id: int) -> int:
    """Keep at most 5 browser subscriptions and 10 app tokens per account."""
    retired = 0
    for platforms, cap in _TOKEN_CAPS:
        cur = await conn.execute(
            """UPDATE device_push_token SET is_active = false
                WHERE token_id IN (
                    SELECT token_id FROM device_push_token
                     WHERE user_id = %s AND is_active AND platform = ANY(%s)
                     ORDER BY last_seen_at DESC, token_id DESC
                     OFFSET %s)""",
            (user_id, list(platforms), cap))
        retired += cur.rowcount
    return retired


async def _deactivate(token: str) -> None:
    """A push service said this endpoint is gone (403/404/410): stop counting it as active."""
    try:
        async with db.tx() as conn:
            await conn.execute(
                "UPDATE device_push_token SET is_active = false WHERE token = %s AND is_active",
                (token,))
    except Exception as exc:                   # noqa: BLE001 - pruning is best effort
        log.warning("[push] could not deactivate a dead token: %s", exc)


def schedule(coro) -> None:
    """Run a push job in the background. Outside an event loop (a unit test calling a route
    directly) it is simply closed: a push is never worth failing the caller over."""
    try:
        task = asyncio.get_running_loop().create_task(coro)
    except RuntimeError:
        coro.close()
        return
    _bg.add(task)
    task.add_done_callback(_bg.discard)


async def drain() -> None:
    """Wait for scheduled pushes. Only a test needs this; a request never blocks on a push."""
    for task in list(_bg):
        try:
            await task
        except Exception:                      # noqa: BLE001 - a failed push is already logged
            pass


def _json(data):
    return db.json_safe(data)


def _b64url_decode(raw: str) -> bytes:
    padding_str = "=" * (-len(raw) % 4)
    return base64.urlsafe_b64decode(raw + padding_str)


def validate_webpush_subscription(endpoint: str, p256dh: str | None, auth: str | None) -> tuple[str, str, str]:
    """Validate an RFC 8291 Web Push subscription (https endpoint, 65-byte 0x04 p256dh, 16-byte auth)."""
    cleaned_endpoint = (endpoint or "").strip()
    parsed = urlparse(cleaned_endpoint)
    if parsed.scheme != "https" or not parsed.netloc or len(cleaned_endpoint) > 2048:
        raise HTTPException(422, {"error": "bad_subscription", "message": "Push endpoint must be an https URL"})
    p256dh_str = str(p256dh or "").strip()
    auth_str = str(auth or "").strip()
    if not p256dh_str or not auth_str:
        raise HTTPException(422, {"error": "missing_push_keys",
                                  "message": "The browser subscription needs p256dh and auth keys"})
    try:
        p256dh_bytes = _b64url_decode(p256dh_str)
        auth_bytes = _b64url_decode(auth_str)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(422, {"error": "bad_subscription", "message": "Invalid web push keys"}) from exc
    if len(p256dh_bytes) != 65 or p256dh_bytes[0] != 0x04 or len(auth_bytes) != 16:
        raise HTTPException(422, {"error": "bad_subscription", "message": "Invalid web push key lengths"})
    return cleaned_endpoint, p256dh_str, auth_str


# ---------------------------------------------------------------- token registry
async def register_token(user_id: int, token: str, platform: str, app_flavor: str = "donor",
                         p256dh: str | None = None, auth: str | None = None) -> dict:
    """Upsert one device token. The same token re-registered (an app restart) just refreshes it.
    For platform='webpush' the token is the W3C push endpoint and p256dh/auth are its keys."""
    async with db.tx() as conn:
        cur = await conn.execute(
            """INSERT INTO device_push_token (user_id, platform, token, app_flavor, p256dh, auth)
               VALUES (%s, %s, %s, %s, %s, %s)
               ON CONFLICT (token) DO UPDATE
                  SET user_id      = EXCLUDED.user_id,
                      platform     = EXCLUDED.platform,
                      app_flavor   = EXCLUDED.app_flavor,
                      p256dh       = coalesce(EXCLUDED.p256dh, device_push_token.p256dh),
                      auth         = coalesce(EXCLUDED.auth, device_push_token.auth),
                      is_active    = true,
                      last_seen_at = now()
                WHERE device_push_token.user_id = EXCLUDED.user_id
                   OR device_push_token.is_active = false
               RETURNING token_id, user_id, platform, token, app_flavor, is_active, last_seen_at""",
            (user_id, platform, token.strip(), app_flavor, p256dh, auth))
        row = await cur.fetchone()
        if row is None:
            raise HTTPException(
                409,
                {
                    "error": "token_owned",
                    "message": "This device token is already registered to another account",
                },
            )
        await _cap_tokens(conn, user_id)
    return _json(row)


async def deactivate_token(user_id: int, token: str) -> bool:
    async with db.tx() as conn:
        cur = await conn.execute(
            """UPDATE device_push_token SET is_active = false
                WHERE user_id = %s AND token = %s AND is_active""",
            (user_id, token.strip()))
        return cur.rowcount > 0


async def list_tokens(user_id: int) -> list[dict]:
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT token_id, platform, app_flavor, last_seen_at, created_at
                 FROM device_push_token
                WHERE user_id = %s AND is_active
                ORDER BY last_seen_at DESC""",
            (user_id,))
        return _json(await cur.fetchall())


async def tokens_for_user(user_id: int, flavors: tuple[str, ...] | None = None) -> list[dict]:
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT token, platform, p256dh, auth FROM device_push_token
                WHERE user_id = %s AND is_active
                  AND (%s::text[] IS NULL OR app_flavor = ANY(%s::text[]))""",
            (user_id, list(flavors) if flavors else None, list(flavors) if flavors else None))
        return _json(await cur.fetchall())


# ---------------------------------------------------------------- FCM HTTP v1
def _service_account() -> dict | None:
    if not (config.FCM_PROJECT_ID and config.FCM_SERVICE_ACCOUNT_JSON):
        return None
    path = Path(config.FCM_SERVICE_ACCOUNT_JSON)
    if not path.exists():
        log.warning("[push:fcm] service account file not found: %s", path)
        return None
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError) as exc:
        log.warning("[push:fcm] cannot read service account: %s", exc)
        return None


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _signed_assertion(service_account: dict) -> str:
    now = int(time.time())
    header = {"alg": "RS256", "typ": "JWT"}
    claims = {
        "iss": service_account["client_email"],
        "scope": _FCM_SCOPE,
        "aud": service_account.get("token_uri", "https://oauth2.googleapis.com/token"),
        "iat": now,
        "exp": now + 3600,
    }
    unsigned = f"{_b64(json.dumps(header).encode())}.{_b64(json.dumps(claims).encode())}"
    key = serialization.load_pem_private_key(service_account["private_key"].encode(), password=None)
    signature = key.sign(unsigned.encode(), padding.PKCS1v15(), hashes.SHA256())
    return f"{unsigned}.{_b64(signature)}"


async def _access_token(service_account: dict) -> str | None:
    cached = _access_cache.get("token")
    if cached and cached[1] > time.time() + 60:
        return cached[0]
    token_uri = service_account.get("token_uri", "https://oauth2.googleapis.com/token")
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.post(token_uri, data={
            "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
            "assertion": _signed_assertion(service_account),
        })
    if response.status_code != 200:
        log.warning("[push:fcm] token exchange failed: %s %s", response.status_code, response.text[:200])
        return None
    body = response.json()
    token = body.get("access_token")
    if token:
        _access_cache["token"] = (token, time.time() + int(body.get("expires_in", 3600)))
    return token


async def _fcm_send(token: str, title: str, body: str, data: dict | None = None) -> bool:
    service_account = _service_account()
    if not service_account:
        return False
    access = await _access_token(service_account)
    if not access:
        return False
    message = {
        "token": token,
        "notification": {"title": title, "body": body},
        "data": {k: str(v) for k, v in (data or {}).items()},
    }
    url = f"https://fcm.googleapis.com/v1/projects/{config.FCM_PROJECT_ID}/messages:send"
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.post(url, json={"message": message},
                                         headers={"Authorization": f"Bearer {access}"})
    except httpx.HTTPError as exc:
        log.warning("[push:fcm] send failed: %s", exc)
        return False
    if response.status_code in (403, 404, 410):
        # the token is dead (uninstalled, expired, or the project moved): stop counting it as active
        log.info("[push:fcm] stale token (%s), deactivating", response.status_code)
        await _deactivate(token)
        return False
    if response.status_code >= 300:
        log.warning("[push:fcm] send failed: %s %s", response.status_code, response.text[:200])
        return False
    return True


# ---------------------------------------------------------------- Web Push (RFC 8291)
def _subscription(device: dict) -> dict:
    return {"endpoint": device["token"],
            "keys": {"p256dh": device.get("p256dh") or "", "auth": device.get("auth") or ""}}


async def _webpush_send(device: dict, title: str, body: str, url: str,
                        data: dict | None = None) -> bool:
    """pywebpush does the encryption and the VAPID signature. It is blocking, so it runs in a
    thread: a slow push service must not hold the event loop."""
    payload = {"title": title, "body": body, "url": url, "data": data or {}}
    sent, status = await asyncio.to_thread(vapid.send_status, _subscription(device), payload)
    if not sent and status in (403, 404, 410):
        log.info("[push:webpush] stale subscription (%s), deactivating", status)
        await _deactivate(device["token"])
    return sent


# ---------------------------------------------------------------- delivery
async def send_to_user(user_id: int, title: str, body: str, url: str,
                       flavors: tuple[str, ...] | None = None,
                       data: dict | None = None) -> dict:
    """Push one message to every active device of one person. Returns counts, never raises.
    Android uses FCM; a browser PWA uses Web Push on the same row set, so one call covers both."""
    devices = await tokens_for_user(user_id, flavors)
    if provider() == "sandbox" and config.IS_PRODUCTION:
        # A production container with no push provider must say so, not pretend it delivered.
        log.warning("[push] refusing a sandbox send in production (user=%s)", user_id)
        return {"provider": "sandbox", "devices": len(devices), "sent": 0,
                "error": "push_provider_misconfigured"}
    if provider() in ("sandbox", "invalid"):
        if provider() == "invalid":
            log.warning("[push] PUSH_PROVIDER=%r is not recognised", config.PUSH_PROVIDER)
            return {"provider": "invalid", "devices": len(devices), "sent": 0,
                    "error": "push_provider_misconfigured"}
        for device in devices:
            _record_sandbox({"user_id": user_id, "platform": device["platform"], "url": url,
                             "title": title, "body": body, "data": data or {}})
        log.info("[push:sandbox] user=%s devices=%s url=%s title=%r body=%r",
                 user_id, len(devices), url, title, body)
        return {"provider": "sandbox", "devices": len(devices), "sent": 0}

    payload = {"url": url, **(data or {})}
    sent = 0
    for device in devices:
        if device["platform"] == "webpush":
            ok = await _webpush_send(device, title, body, url, payload)
        else:
            ok = await _fcm_send(device["token"], title, body, payload)
        if ok:
            sent += 1
    log.info("[push] user=%s devices=%s sent=%s", user_id, len(devices), sent)
    return {"provider": provider(), "devices": len(devices), "sent": sent}


async def donor_alert(request_id: int, round_no: int) -> dict:
    """The donors alerted in one round, told that a family needs them."""
    try:
        async with db.pool.connection() as conn:
            cur = await conn.execute(
                """SELECT a.donor_id, r.blood_group, r.urgency, h.name AS hospital
                     FROM donor_alert a
                     JOIN blood_request r USING (request_id)
                     JOIN hospital h USING (hospital_id)
                    WHERE a.request_id = %s AND a.round_no = %s""",
                (request_id, round_no))
            rows = await cur.fetchall()
        title = "Blood needed near you"
        total = {"provider": provider(), "donors": len(rows), "sent": 0}
        for row in rows:
            result = await send_to_user(
                row["donor_id"],
                title,
                f"{row['blood_group']} needed ({row['urgency']}) at {row['hospital']}. Can you donate?",
                f"{config.PUBLIC_BASE_URL}/alert/{request_id}",
                flavors=("donor",),
                data={"request_id": request_id, "type": "donor_alert"},
            )
            total["sent"] += int(result.get("sent", 0))
        return total
    except Exception as exc:                        # a push never breaks a request
        log.warning("[push] donor alert %s round %s failed: %s", request_id, round_no, exc)
        return {"provider": provider(), "error": "push_failed"}


async def rider_dispatch(mission_id: int) -> dict:
    """A donor accepted and needs a rider: tell the rider assigned to the mission, or every
    on-duty rider when nobody has taken it yet (the open board)."""
    try:
        async with db.pool.connection() as conn:
            cur = await conn.execute(
                """SELECT m.rider_id, m.travel_mode, r.blood_group, h.name AS hospital
                     FROM mission m
                     JOIN blood_request r USING (request_id)
                     JOIN hospital h USING (hospital_id)
                    WHERE m.mission_id = %s""",
                (mission_id,))
            row = await cur.fetchone()
            if not row:
                return {"provider": provider(), "sent": 0, "skipped": "no_mission"}
            if row["rider_id"] is not None:
                recipients = [row["rider_id"]]
                title, body = "Pickup assigned", \
                    f"Collect {row['blood_group']} at {row['hospital']}. Tap to open the trip."
            else:
                cur = await conn.execute("SELECT user_id FROM rider WHERE on_duty")
                recipients = [r["user_id"] for r in await cur.fetchall()]
                title, body = "New donor needs a ride", \
                    f"{row['blood_group']} at {row['hospital']}. Open trips are on your page."
        sent = 0
        for user_id in recipients:
            result = await send_to_user(
                user_id, title, body, f"{config.PUBLIC_BASE_URL}/rider",
                flavors=("rider",),
                data={"mission_id": mission_id, "type": "rider_dispatch"},
            )
            sent += int(result.get("sent", 0))
        return {"provider": provider(), "riders": len(recipients), "sent": sent}
    except Exception as exc:
        log.warning("[push] rider dispatch %s failed: %s", mission_id, exc)
        return {"provider": provider(), "error": "push_failed"}


async def staff_new_request(request_id: int) -> int:
    """A new request is waiting: notify the staff of that hospital via device_push_token."""
    try:
        async with db.pool.connection() as conn:
            cur = await conn.execute(
                """SELECT r.blood_group, r.bags_needed, r.urgency, h.name AS hospital, st.user_id
                     FROM blood_request r
                     JOIN hospital h USING (hospital_id)
                     JOIN hospital_staff st ON st.hospital_id = r.hospital_id
                    WHERE r.request_id = %s""", (request_id,))
            rows = await cur.fetchall()
        sent = 0
        for row in rows:
            res = await send_to_user(
                row["user_id"],
                f"Approve: {row['blood_group']} x{row['bags_needed']} ({row['urgency']})",
                f"New blood request at {row['hospital']}. Check the slip and approve.",
                f"{config.PUBLIC_BASE_URL}/staff",
                data={"request_id": request_id, "type": "staff_new_request"},
            )
            sent += int(res.get("sent", 0))
        log.info("[staff] request %s waiting for approval, %s staff notified", request_id, sent)
        return sent
    except Exception as exc:                        # a push never breaks a request
        log.warning("[staff] request %s notification failed: %s", request_id, exc)
        return 0


async def approval_overdue(request_id: int) -> int:
    """The hospital hasn't approved in time: remind its staff and alert every BloodRide admin."""
    try:
        async with db.pool.connection() as conn:
            cur = await conn.execute(
                """SELECT u.user_id, u.account_type, r.blood_group, r.bags_needed, r.urgency, h.name AS hospital
                     FROM blood_request r
                     JOIN hospital h USING (hospital_id)
                     JOIN app_user u ON u.account_type = 'admin'
                          OR u.user_id IN (SELECT user_id FROM hospital_staff WHERE hospital_id = r.hospital_id)
                    WHERE r.request_id = %s""", (request_id,))
            rows = await cur.fetchall()
        sent = 0
        for row in rows:
            if row["account_type"] == "admin":
                title = f"Overdue: {row['hospital']} hasn't approved {row['blood_group']}"
                body = "Call the blood bank, confirm the slip, and approve it from the staff page."
            else:
                title = f"Still waiting: {row['blood_group']} x{row['bags_needed']} ({row['urgency']})"
                body = "A family is waiting for your approval. The BloodRide team has been told."
            res = await send_to_user(
                row["user_id"],
                title,
                body,
                f"{config.PUBLIC_BASE_URL}/staff",
                data={"request_id": request_id, "type": "approval_overdue"},
            )
            sent += int(res.get("sent", 0))
        log.info("[escalation] request %s: %s reminders sent", request_id, sent)
        return sent
    except Exception as exc:
        log.warning("[escalation] request %s overdue push failed: %s", request_id, exc)
        return 0


async def standby_ping(request_id: int) -> int:
    """Zero-PII standby ping when an incoming slip passes automated checks (staff still must approve).
    Does NOT create donor_alert rows; only tells nearby active donors to keep alerts enabled."""
    try:
        async with db.pool.connection() as conn:
            cur = await conn.execute(
                """SELECT DISTINCT d.user_id, r.blood_group, r.component, h.name AS hospital
                     FROM blood_request r
                     JOIN hospital h USING (hospital_id)
                     JOIN donor d ON d.blood_group = r.blood_group AND d.is_available
                      AND (d.next_eligible_date IS NULL OR d.next_eligible_date <= (now() AT TIME ZONE 'Asia/Dhaka')::date)
                      AND ST_DWithin(d.home_location, h.location, 8000)
                     JOIN health_verdict hv ON hv.donor_id = d.user_id AND hv.verdict = 'can_donate'
                     JOIN device_push_token t ON t.user_id = d.user_id AND t.is_active
                    WHERE r.request_id = %s
                    LIMIT 10""",
                (request_id,),
            )
            rows = await cur.fetchall()
        sent = 0
        for row in rows:
            res = await send_to_user(
                row["user_id"],
                f"Standby: {row['blood_group']} ({row['component']}) near {row['hospital']}",
                "A request is awaiting blood-bank sign-off nearby. Keep alerts on if you can help.",
                f"{config.PUBLIC_BASE_URL}/donor",
                flavors=("donor",),
                data={"request_id": request_id, "type": "standby_ping"},
            )
            sent += int(res.get("sent", 0))
        log.info("[standby] request %s: %s zero-PII standby pings sent", request_id, sent)
        return sent
    except Exception as exc:
        log.warning("[standby] request %s ping failed: %s", request_id, exc)
        return 0
