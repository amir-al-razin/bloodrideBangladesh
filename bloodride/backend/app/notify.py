"""Donor alerts by web push and Telegram. Owner: the donor builder.

Every alert is also printed to the server log, so the demo works even with no channel set up.
"""
import asyncio
import base64
import hashlib
import hmac
import json
import logging
import os
import threading

import httpx
from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid
from pywebpush import WebPushException, webpush

from . import db
from .config import (FRONTEND_URL, LINK_SECRET, TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME,
                     VAPID_DIR, VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, VAPID_SUBJECT)

log = logging.getLogger("bloodride.notify")

# ---------------------------------------------------------------- web push keys
# The keypair is loaded (or generated) on FIRST USE, never at import. Writing a file during a module
# import crashes every worker when the volume is root-owned, and two workers that each generate a
# key produce two different keypairs, so half the pushes fail (AUDIT 10A P0-1, P2-2). The creation
# below is atomic: os.O_CREAT|O_EXCL means exactly one process wins the race and the others read
# what it wrote. A failure is a warning, not a crash: push is a nudge, not the only channel.
_vapid_lock = threading.Lock()
_vapid_state: dict = {"vapid": None, "signing_key": None, "public": "", "fingerprint": "", "tried": False}


def _public_b64(vapid: Vapid) -> str:
    raw = vapid.public_key.public_bytes(serialization.Encoding.X962,
                                        serialization.PublicFormat.UncompressedPoint)
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _create_keypair_file(path) -> bool:
    """Create the PEM once, atomically. True when this process wrote it, False when it lost the
    race (the winner's file is readable) or the directory refuses writes."""
    try:
        VAPID_DIR.mkdir(parents=True, exist_ok=True)
        fd = os.open(str(path), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    except FileExistsError:
        return False
    except OSError as exc:
        log.warning("web push is off: cannot create %s (%s)", path, exc)
        raise
    try:
        fresh = Vapid()
        fresh.generate_keys()
        with os.fdopen(fd, "wb") as handle:
            handle.write(fresh.private_pem())
        return True
    except Exception as exc:                       # noqa: BLE001 - one worker, one bad volume
        log.warning("web push is off: cannot generate a VAPID key in %s (%s)", path, exc)
        try:
            os.unlink(str(path))
        except OSError:
            pass
        return False


def _load_vapid() -> dict:
    """(vapid, signing key, base64url public key, fingerprint). Blocking, so guard with the lock."""
    if VAPID_PRIVATE_KEY:
        try:
            vapid = Vapid.from_pem(VAPID_PRIVATE_KEY.encode())
        except Exception as exc:                   # noqa: BLE001 - a bad secret must not stop boot
            log.warning("VAPID_PRIVATE_KEY is not a usable PEM (%s): web push is off", exc)
            return {"vapid": None, "signing_key": None, "public": "", "fingerprint": ""}
        derived = _public_b64(vapid)
        supplied = (VAPID_PUBLIC_KEY or "").strip()
        if supplied and supplied != derived:
            # Advertising a public key whose private half we do not hold makes every push fail.
            log.warning("VAPID_PUBLIC_KEY does not match VAPID_PRIVATE_KEY: advertising the derived key")
        return {"vapid": vapid, "signing_key": VAPID_PRIVATE_KEY, "public": derived,
                "fingerprint": hashlib.sha256(derived.encode()).hexdigest()[:16]}

    pem = VAPID_DIR / "private_key.pem"
    try:
        _create_keypair_file(pem)
        vapid = Vapid.from_file(str(pem))
    except Exception as exc:                       # noqa: BLE001 - read-only volume, bad PEM, ...
        log.warning("web push is off: cannot use %s (%s)", pem, exc)
        return {"vapid": None, "signing_key": None, "public": "", "fingerprint": ""}
    derived = _public_b64(vapid)
    return {"vapid": vapid, "signing_key": str(pem), "public": derived,
            "fingerprint": hashlib.sha256(derived.encode()).hexdigest()[:16]}


def _get_vapid() -> dict:
    """The keypair, loaded at most once per process. Tests may reset _vapid_state['tried']."""
    if _vapid_state["tried"]:
        return _vapid_state
    with _vapid_lock:
        if not _vapid_state["tried"]:
            _vapid_state.update(_load_vapid())
            _vapid_state["tried"] = True
            if _vapid_state["public"]:
                log.info("web push VAPID key ready (fingerprint %s)", _vapid_state["fingerprint"])
    return _vapid_state


def vapid_public_key() -> str:
    """The key the PWA subscribes with, read at call time so a test can replace it."""
    return _get_vapid()["public"]


def vapid_fingerprint() -> str:
    """A short, stable identifier for the public key. Two workers with the same fingerprint agree."""
    return _get_vapid()["fingerprint"]


def _send_push_status(subscription: dict, payload: dict) -> tuple[bool, int | None]:
    """(sent, HTTP status of the push service). The status lets push.py prune dead endpoints."""
    state = _get_vapid()
    if not state["signing_key"]:
        return False, None
    try:
        webpush(subscription_info=subscription, data=json.dumps(payload),
                vapid_private_key=state["signing_key"], vapid_claims={"sub": VAPID_SUBJECT}, ttl=3600)
        return True, 200
    except WebPushException as exc:
        status = getattr(getattr(exc, "response", None), "status_code", None)
        log.warning("web push failed%s: %s", f" ({status})" if status else "", _redact(str(exc)))
        return False, status
    except Exception as exc:                       # noqa: BLE001 - a malformed subscription
        log.warning("web push failed: %s: %s", type(exc).__name__, _redact(str(exc)))
        return False, None


def _send_push(subscription: dict, payload: dict) -> bool:
    return _send_push_status(subscription, payload)[0]


# ---------------------------------------------------------------- Telegram
def _tg_api() -> str:
    return f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}"


def _redact(text: str) -> str:
    """httpx puts the whole URL into its exception message, and the URL contains the bot token.
    Nothing that leaves this module may carry it (AUDIT 10A P2-6)."""
    text = str(text)
    if TELEGRAM_BOT_TOKEN:
        text = text.replace(TELEGRAM_BOT_TOKEN, "***")
    return text


def telegram_enabled() -> bool:
    return bool(TELEGRAM_BOT_TOKEN)


def link_code(donor_id: int) -> str:
    """A code only the server can make, so nobody can link someone else's Telegram."""
    sig = hmac.new(LINK_SECRET.encode(), str(donor_id).encode(), hashlib.sha256).hexdigest()[:10]
    return f"{donor_id}_{sig}"


def telegram_link(donor_id: int) -> str | None:
    if not (TELEGRAM_BOT_TOKEN and TELEGRAM_BOT_USERNAME):
        return None
    return f"https://t.me/{TELEGRAM_BOT_USERNAME}?start={link_code(donor_id)}"


async def _tg_send(client: httpx.AsyncClient, chat_id: str, text: str) -> bool:
    try:
        r = await client.post(f"{_tg_api()}/sendMessage",
                              json={"chat_id": chat_id, "text": text, "disable_web_page_preview": True})
        return r.status_code == 200
    except httpx.HTTPError as exc:
        log.warning("telegram send failed: %s", _redact(exc))
        return False


# One poller per API process would mean two workers calling getUpdates with the same offset, which
# splits the updates between them and returns 409. An advisory lock lets exactly one poll.
TELEGRAM_LOCK_KEY = 1112862722


async def telegram_poller() -> None:
    """Long-polls the bot for '/start <code>' and links that chat to the donor."""
    if not TELEGRAM_BOT_TOKEN:
        return
    from .config import DATABASE_URL
    dsn = os.getenv("TEST_DATABASE_URL") or DATABASE_URL
    owner = None
    try:
        owner = await psycopg_connect(dsn)
        cur = await owner.execute("SELECT pg_try_advisory_lock(%s) AS mine", (TELEGRAM_LOCK_KEY,))
        if not (await cur.fetchone())["mine"]:
            log.info("telegram poller not started: another worker holds the lock")
            await owner.close()
            return
    except Exception as exc:                       # noqa: BLE001 - no lock, no poller
        log.warning("telegram poller not started: %s", _redact(exc))
        if owner is not None:
            try:
                await owner.close()
            except Exception:                      # noqa: BLE001
                pass
        return

    offset = 0
    try:
        async with httpx.AsyncClient(timeout=40) as client:
            while True:
                try:
                    r = await client.get(f"{_tg_api()}/getUpdates", params={"timeout": 30, "offset": offset})
                    for upd in r.json().get("result", []):
                        offset = upd["update_id"] + 1
                        msg = upd.get("message") or {}
                        text, chat = msg.get("text", ""), str(msg.get("chat", {}).get("id", ""))
                        if not text.startswith("/start"):
                            continue
                        code = text.partition(" ")[2].strip()
                        donor_id = code.split("_")[0]
                        if donor_id.isdigit() and hmac.compare_digest(code, link_code(int(donor_id))):
                            async with db.pool.connection() as conn:
                                await conn.execute(
                                    """INSERT INTO notification_channel (user_id, channel_type, address)
                                       VALUES (%s, 'telegram', %s) ON CONFLICT DO NOTHING""",
                                    (int(donor_id), chat))
                            await _tg_send(client, chat, "BloodRide alerts are now on for this chat")
                        else:
                            await _tg_send(client, chat, "Open BloodRide and use the 'Link Telegram' button")
                except asyncio.CancelledError:
                    raise
                except Exception as exc:                   # keep polling through network hiccups
                    log.warning("telegram poll error: %s", _redact(exc))
                    await asyncio.sleep(5)
    finally:
        try:
            await owner.execute("SELECT pg_advisory_unlock(%s)", (TELEGRAM_LOCK_KEY,))
            await owner.close()
        except Exception:                          # noqa: BLE001 - closing a dead connection
            pass


async def psycopg_connect(dsn: str):
    import psycopg
    from psycopg.rows import dict_row
    return await psycopg.AsyncConnection.connect(
        dsn, autocommit=True, row_factory=dict_row, connect_timeout=5,
        options="-c statement_timeout=15000 -c timezone=Asia/Dhaka")


# ---------------------------------------------------------------- sending one alert round
async def alert_round(request_id: int, round_no: int) -> int:
    """Send round `round_no` of a request to every alerted donor's channels. Returns messages sent.

    One bad subscription must not abort the round (AUDIT 10A P2-4), so every recipient is wrapped.
    """
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT a.donor_id, a.distance_km, u.full_name, r.blood_group, r.bags_needed,
                      r.urgency, r.needed_by, h.name AS hospital,
                      coalesce(json_agg(json_build_object('type', c.channel_type, 'address', c.address))
                               FILTER (WHERE c.channel_id IS NOT NULL), '[]') AS channels
                 FROM donor_alert a
                 JOIN app_user u ON u.user_id = a.donor_id
                 JOIN blood_request r USING (request_id)
                 JOIN hospital h USING (hospital_id)
                 LEFT JOIN notification_channel c ON c.user_id = a.donor_id AND c.is_active
                WHERE a.request_id = %s AND a.round_no = %s
                GROUP BY a.donor_id, a.distance_km, u.full_name, r.request_id, h.name""",
            (request_id, round_no))
        rows = await cur.fetchall()

    sent = 0
    async with httpx.AsyncClient(timeout=10) as client:
        for row in rows:
            try:
                url = f"{FRONTEND_URL}/alert/{request_id}"
                title = f"{row['blood_group']} blood needed ({row['urgency']})"
                body = f"{row['hospital']}, {row['distance_km']} km from you. Can you donate?"
                log.info("[alert] round %s -> %s (%s km): %s", round_no, row["full_name"],
                         row["distance_km"], url)
                for ch in row["channels"]:
                    if ch["type"] == "web_push":
                        ok = await asyncio.to_thread(_send_push, json.loads(ch["address"]),
                                                     {"title": title, "body": body, "url": url})
                    elif ch["type"] == "telegram" and TELEGRAM_BOT_TOKEN:
                        ok = await _tg_send(client, ch["address"], f"BloodRide: {title}\n{body}\n{url}")
                    else:
                        ok = False
                    sent += ok
            except Exception as exc:               # noqa: BLE001 - one donor, one bad channel
                log.warning("[alert] request %s donor %s skipped: %s: %s",
                            request_id, row.get("donor_id"), type(exc).__name__, _redact(exc))
    return sent


# ---------------------------------------------------------------- telling hospital staff
async def staff_new_request(request_id: int) -> int:
    """A new request is waiting: notify the staff of that hospital (web push). The staff page also
    refreshes by itself, so this is a nudge, not the only way they find out."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT r.blood_group, r.bags_needed, r.urgency, h.name AS hospital, c.address
                 FROM blood_request r
                 JOIN hospital h USING (hospital_id)
                 JOIN hospital_staff st ON st.hospital_id = r.hospital_id
                 JOIN notification_channel c ON c.user_id = st.user_id
                      AND c.channel_type = 'web_push' AND c.is_active
                WHERE r.request_id = %s""", (request_id,))
        rows = await cur.fetchall()
    sent = 0
    for row in rows:
        try:
            payload = {"title": f"Approve: {row['blood_group']} x{row['bags_needed']} ({row['urgency']})",
                       "body": f"New blood request at {row['hospital']}. Check the slip and approve.",
                       "url": f"{FRONTEND_URL}/staff"}
            sent += await asyncio.to_thread(_send_push, json.loads(row["address"]), payload)
        except Exception as exc:                   # noqa: BLE001
            log.warning("[staff] request %s: one subscription skipped: %s", request_id, exc)
    log.info("[staff] request %s waiting for approval, %s staff notified", request_id, sent)
    return sent


async def stall_notice(request_id: int) -> int:
    """A searching request has waited past the stall threshold with nobody reserved. Ops is told
    once: the caller has already set blood_request.stall_notified_at, so a 60-second worker cannot
    repeat this. Telegram is the human channel; the log line is the audit trail."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT r.blood_group, r.bags_needed, r.urgency, r.search_round, h.name AS hospital,
                      a.address
                 FROM blood_request r
                 JOIN hospital h USING (hospital_id)
                 LEFT JOIN app_user u ON u.account_type = 'admin'
                 LEFT JOIN notification_channel a ON a.user_id = u.user_id
                      AND a.channel_type = 'telegram' AND a.is_active
                WHERE r.request_id = %s""", (request_id,))
        rows = await cur.fetchall()
    first = rows[0] if rows else None
    text = (f"BloodRide stall: {first['blood_group']} x{first['bags_needed']} at "
            f"{first['hospital']} is still searching after round {first['search_round']} "
            f"with no donor reserved. Request {request_id}." if first else
            f"BloodRide stall: request {request_id} is searching with no donor reserved.")
    log.warning("[stall] request %s: %s", request_id, text)
    if not TELEGRAM_BOT_TOKEN:
        return 0
    sent = 0
    async with httpx.AsyncClient(timeout=10) as client:
        for row in rows:
            if not row["address"]:
                continue
            try:
                sent += await _tg_send(client, row["address"], text)
            except Exception as exc:               # noqa: BLE001
                log.warning("[stall] request %s: one chat skipped: %s", request_id, _redact(exc))
    return sent


async def approval_overdue(request_id: int) -> int:
    """The hospital hasn't approved in time: remind its staff and alert every BloodRide admin."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT u.account_type, r.blood_group, r.bags_needed, r.urgency, h.name AS hospital, c.address
                 FROM blood_request r
                 JOIN hospital h USING (hospital_id)
                 JOIN app_user u ON u.account_type = 'admin'
                      OR u.user_id IN (SELECT user_id FROM hospital_staff WHERE hospital_id = r.hospital_id)
                 JOIN notification_channel c ON c.user_id = u.user_id
                      AND c.channel_type = 'web_push' AND c.is_active
                WHERE r.request_id = %s""", (request_id,))
        rows = await cur.fetchall()
    sent = 0
    for row in rows:
        try:
            if row["account_type"] == "admin":
                title = f"Overdue: {row['hospital']} hasn't approved {row['blood_group']}"
                body = "Call the blood bank, confirm the slip, and approve it from the staff page."
            else:
                title = f"Still waiting: {row['blood_group']} x{row['bags_needed']} ({row['urgency']})"
                body = "A family is waiting for your approval. The BloodRide team has been told."
            sent += await asyncio.to_thread(_send_push, json.loads(row["address"]),
                                            {"title": title, "body": body, "url": f"{FRONTEND_URL}/staff"})
        except Exception as exc:                   # noqa: BLE001
            log.warning("[escalation] request %s: one subscription skipped: %s", request_id, exc)
    log.info("[escalation] request %s: %s reminders sent", request_id, sent)
    return sent


async def standby_ping(request_id: int) -> int:
    """Zero-PII standby ping when an incoming slip passes automated checks (staff still must approve).
    Does NOT create donor_alert rows; only tells nearby active donors to keep alerts enabled."""
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT r.blood_group, r.component, h.name AS hospital, c.address
                 FROM blood_request r
                 JOIN hospital h USING (hospital_id)
                 JOIN donor d ON d.blood_group = r.blood_group AND d.is_available
                  AND (d.next_eligible_date IS NULL OR d.next_eligible_date <= current_date)
                  AND ST_DWithin(d.home_location, h.location, 8000)
                 JOIN health_verdict hv ON hv.donor_id = d.user_id AND hv.verdict = 'can_donate'
                 JOIN notification_channel c ON c.user_id = d.user_id
                  AND c.channel_type = 'web_push' AND c.is_active
                WHERE r.request_id = %s
                LIMIT 10""",
            (request_id,),
        )
        rows = await cur.fetchall()
    sent = 0
    for row in rows:
        try:
            payload = {
                "title": f"Standby: {row['blood_group']} ({row['component']}) near {row['hospital']}",
                "body": "A request is awaiting blood-bank sign-off nearby. Keep alerts on if you can help.",
                "url": f"{FRONTEND_URL}/donor",
            }
            sent += await asyncio.to_thread(_send_push, json.loads(row["address"]), payload)
        except Exception as exc:                   # noqa: BLE001
            log.warning("[standby] request %s: one subscription skipped: %s", request_id, exc)
    log.info("[standby] request %s: %s zero-PII standby pings sent", request_id, sent)
    return sent
