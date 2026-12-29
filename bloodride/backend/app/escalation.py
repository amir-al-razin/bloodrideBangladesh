"""The automated escalation worker. One idempotent tick, every 60 seconds.

What a tick does, in this order:
  A. WIDEN  every approved, still searching request that is short of bags and whose last round went
             out longer ago than ESCALATION_WIDEN_MINUTES. The round rules stay in the database
             (escalation_widen_candidates), the alert send reuses the same send_alert_wave procedure
             the staff approval path uses, and only the newly alerted donors get an SMS and a push.
  B. EXPIRE requests that passed needed_by with nobody on the way (expire_stale_requests).
  C. FLAG   a searching request that has waited ESCALATION_STALL_MINUTES with zero reserved donors,
             exactly once (blood_request.stall_notified_at, set in SQL).
  D. RELEASE an en_route claim whose rider never confirmed the pickup and whose phone has gone quiet
             (release_abandoned_ride_claims), then re-offer the trip on the riders' open board.
Each tick also completes self-travel missions whose donor has donated and rested
(complete_self_travel_missions): no rider exists to drop them off.

Why an advisory lock: Uvicorn can run more than one worker, and a clock can fire twice. Every
statement in the tick runs inside one transaction that first asks PostgreSQL for
pg_try_advisory_xact_lock. A second worker gets false immediately and does nothing, so a tick can
never double-widen or double-SMS. The lock is transaction-scoped, so a crash releases it.
"""
from __future__ import annotations

import asyncio
import logging

import psycopg

from . import db, events, notify, push
from .config import (ALERT_RADII_KM, APPROVAL_MINUTES, ESCALATION_INTERVAL_SECONDS,
                     ESCALATION_STALL_MINUTES, ESCALATION_WIDEN_MINUTES, RIDER_GPS_STALE_MINUTES,
                     RIDER_PICKUP_TIMEOUT_MINUTES)
from .routes.requests import fanout_round, send_round_on

log = logging.getLogger("bloodride.escalation")

# One key for the whole worker. Arbitrary but stable, so every process agrees.
LOCK_KEY = 1112862721

COUNTS = ("widened", "newly_alerted", "expired", "overdue_approvals", "stalled_notified",
          "abandoned_trips_released")


def _empty() -> dict:
    return {key: 0 for key in COUNTS}


async def run_escalation_tick() -> dict:
    """Run one tick and return the structured counts. Safe to call from a route or from the loop."""
    counts = _empty()
    alert_rounds: list[tuple[int, int]] = []      # (request_id, round_no) to fan out after commit
    reoffer: list[tuple[int, int]] = []           # (mission_id, request_id) to put back on the board
    stalled: list[int] = []
    expired: list[int] = []
    overdue: list[int] = []

    async with db.pool.connection() as conn:
        async with conn.transaction():
            cur = await conn.execute("SELECT pg_try_advisory_xact_lock(%s) AS locked", (LOCK_KEY,))
            if not (await cur.fetchone())["locked"]:
                log.info("escalation tick skipped: another worker holds the lock")
                return counts

            # ---------------------------------------------------------------- A. widen
            cur = await conn.execute(
                "SELECT request_id, next_round FROM escalation_widen_candidates(%s, %s)",
                (len(ALERT_RADII_KM), ESCALATION_WIDEN_MINUTES))
            candidates = await cur.fetchall()
            for candidate in candidates:
                request_id = candidate["request_id"]
                try:
                    async with conn.transaction():          # savepoint: one closed request
                        res = await send_round_on(conn, request_id)   # does not abort the tick
                        await conn.execute(
                            "UPDATE blood_request SET last_widened_at = now() WHERE request_id = %s",
                            (request_id,))
                except psycopg.Error as exc:
                    log.info("request %s: widening skipped (%s)", request_id, exc.diag.message_primary or exc)
                    continue
                counts["widened"] += 1
                counts["newly_alerted"] += int(res["alerted"] or 0)
                if res["alerted"]:
                    alert_rounds.append((request_id, res["round"]))
                log.info("request %s: widened to round %s (%s km), %s newly alerted",
                         request_id, res["round"], res["radius_km"], res["alerted"])

            # ---------------------------------------------------------------- self-travel rest is over
            cur = await conn.execute("SELECT mission_id FROM complete_self_travel_missions()")
            for row in await cur.fetchall():
                log.info("mission %s: self-travel donor has rested, completed", row["mission_id"])

            # ---------------------------------------------------------------- B. expire
            cur = await conn.execute("SELECT request_id FROM expire_stale_requests()")
            expired = [row["request_id"] for row in await cur.fetchall()]
            counts["expired"] = len(expired)

            # ---------------------------------------------------------------- C. overdue approvals
            cur = await conn.execute(
                "SELECT request_id FROM escalate_overdue_approvals(%s, %s, %s)",
                (APPROVAL_MINUTES["emergency"], APPROVAL_MINUTES["urgent"],
                 APPROVAL_MINUTES["scheduled"]))
            overdue = [row["request_id"] for row in await cur.fetchall()]
            counts["overdue_approvals"] = len(overdue)

            # ---------------------------------------------------------------- D. stalled
            cur = await conn.execute("SELECT request_id FROM escalation_stalled_requests(%s)",
                                     (ESCALATION_STALL_MINUTES,))
            stalled = [row["request_id"] for row in await cur.fetchall()]
            counts["stalled_notified"] = len(stalled)

            # ---------------------------------------------------------------- D. abandoned claim
            cur = await conn.execute("SELECT mission_id, request_id FROM release_abandoned_ride_claims(%s, %s)",
                                     (RIDER_PICKUP_TIMEOUT_MINUTES, RIDER_GPS_STALE_MINUTES))
            released = await cur.fetchall()
            counts["abandoned_trips_released"] = len(released)
            reoffer = [(row["mission_id"], row["request_id"]) for row in released]

    # Everything below is after the commit: a notification can never hold the lock or a row lock.
    for request_id, round_no in alert_rounds:
        push.schedule(fanout_round(request_id, round_no))
    for request_id in expired:
        log.info("request %s: expired unfilled past needed_by", request_id)
    for request_id in overdue:
        log.info("request %s: not approved in time, BloodRide team alerted", request_id)
        await push.approval_overdue(request_id)
    for request_id in stalled:
        await notify.stall_notice(request_id)
    for mission_id, request_id in reoffer:
        log.info("mission %s: rider claim released after no pickup, re-offering the trip", mission_id)
        push.schedule(push.rider_dispatch(mission_id))
        events.broadcaster.publish(request_id)

    if any(counts.values()):
        log.info("escalation tick: %s", counts)
    return counts


async def loop() -> None:
    """The 60-second worker. Cancelled cleanly by the FastAPI lifespan on shutdown."""
    while True:
        try:
            await run_escalation_tick()
        except asyncio.CancelledError:
            raise
        except Exception as exc:                    # keep ticking through a database hiccup
            log.warning("escalation loop error: %s", exc)
        await asyncio.sleep(max(1, ESCALATION_INTERVAL_SECONDS))
