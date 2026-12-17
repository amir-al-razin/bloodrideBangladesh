"""Donor and ops alerts by Telegram.

Every alert is also printed to the server log, so the demo works even with no Telegram bot set up.
Web Push and FCM delivery live in push.py (via vapid.py) against device_push_token.
"""
import asyncio
import hashlib
import hmac
import logging
import os

import httpx

from . import db
from .config import FRONTEND_URL, LINK_SECRET, TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME

log = logging.getLogger("bloodride.notify")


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


# ---------------------------------------------------------------- sending one alert round (Telegram)
async def alert_round(request_id: int, round_no: int) -> int:
    """Send round `round_no` of a request to alerted donors' active Telegram chats.

    Web Push and FCM are handled separately by push.donor_alert against device_push_token.
    """
    async with db.pool.connection() as conn:
        cur = await conn.execute(
            """SELECT a.donor_id, a.distance_km, u.full_name, r.blood_group, r.urgency,
                      h.name AS hospital, c.address AS chat_id
                 FROM donor_alert a
                 JOIN app_user u ON u.user_id = a.donor_id
                 JOIN blood_request r USING (request_id)
                 JOIN hospital h USING (hospital_id)
                 LEFT JOIN notification_channel c ON c.user_id = a.donor_id
                      AND c.channel_type = 'telegram' AND c.is_active
                WHERE a.request_id = %s AND a.round_no = %s""",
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
                if row["chat_id"] and TELEGRAM_BOT_TOKEN:
                    if await _tg_send(client, row["chat_id"], f"BloodRide: {title}\n{body}\n{url}"):
                        sent += 1
            except Exception as exc:               # noqa: BLE001 - one donor, one bad channel
                log.warning("[alert] request %s donor %s skipped: %s: %s",
                            request_id, row.get("donor_id"), type(exc).__name__, _redact(exc))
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
