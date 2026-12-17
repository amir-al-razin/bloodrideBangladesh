"""BloodRide API. Run:  uvicorn app.main:app --reload --port 8000  (from backend/)."""
import asyncio
import json
import logging
from contextlib import asynccontextmanager

import psycopg
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.base import BaseHTTPMiddleware

from . import config, db, escalation, events, notify, payments, push, ratelimit, search, slip_check, sms
from .config import CORS_ORIGINS
from .routes import (admin, alerts, auth, dev_sandbox, devices, donors, leader, ops, requests,
                     rider, staff, track)
from .routes.push import router as push_router

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
log = logging.getLogger("bloodride.main")

# Emission order matters and Starlette builds the stack from the outside in: the middleware added
# LAST is the outermost. So security headers wrap everything, CORS wraps the rate limiter, and the
# rate limiter answers a 429 INSIDE CORS. That last part is the fix (AUDIT 10A P3-5): a browser
# that is rate limited has to read the Retry-After message, and it cannot read it without
# Access-Control-Allow-Origin on the 429.
_SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "geolocation=(self), camera=(self), microphone=()",
}


@asynccontextmanager
async def lifespan(app: FastAPI):
    # A production container with a default secret or with OTP debugging on must not serve traffic.
    problems = config.production_config_problems()
    if problems:
        raise RuntimeError("refusing to start in production: " + "; ".join(problems))
    await db.pool.open(wait=True)
    # One background worker owns widening, expiry, stall alerts and abandoned rider claims. The
    # escalation tick takes a PostgreSQL advisory lock, so two Uvicorn workers still run it once.
    # With ESCALATION_ENABLED=false the old 30-second search loop is kept for an operator who needs
    # the previous behaviour; never both, or a round would be sent twice.
    worker = escalation.loop() if config.ESCALATION_ENABLED else search.loop()
    tasks = [asyncio.create_task(notify.telegram_poller()), asyncio.create_task(worker)]
    yield
    for t in tasks:
        t.cancel()
    # Cancel cleanly and do not let a wedged task hold shutdown past uvicorn's graceful window.
    try:
        await asyncio.wait_for(asyncio.gather(*tasks, return_exceptions=True), timeout=5)
    except asyncio.TimeoutError:
        log.warning("a background task did not stop within 5 seconds")
    await events.broadcaster.stop()
    await db.pool.close()


app = FastAPI(title="BloodRide API", version="0.3.0-pilot", lifespan=lifespan)


def _match_rate_rule(method: str, path: str):
    """Kept for callers that ask main what the limiter does. The rules live in ratelimit.py."""
    rules = ratelimit.match_rule(method, path)
    if not rules:
        return None
    first = rules[0]
    return first.name, first.limit, first.window


class RateLimitMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        return await ratelimit.middleware(request, call_next)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        response = await call_next(request)
        for name, value in _SECURITY_HEADERS.items():
            response.headers.setdefault(name, value)
        return response


for r in (auth, requests, track, alerts, donors, rider, staff, admin, ops, leader, devices):
    app.include_router(r.router)
app.include_router(push_router)

# The dev sandbox is a local testing surface, never part of a deployment: it exists only when this
# process is not production, and each of its routes checks again on every call (routes/dev_sandbox).
if not dev_sandbox.production_locked():
    app.include_router(dev_sandbox.router)
    log.info("dev sandbox mounted at /api/dev (ENVIRONMENT=%s)", config.ENVIRONMENT)


# Order: added last is outermost. rate limit inside CORS, security headers outside both.
app.add_middleware(RateLimitMiddleware)
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"],
                   expose_headers=["Retry-After"])
app.add_middleware(SecurityHeadersMiddleware)


# ---------------------------------------------------------------- payments
async def _webhook_payload(request: Request) -> dict:
    """A payment callback arrives as JSON from our own sandbox and as a form post from SSLCommerz,
    which posts `application/x-www-form-urlencoded`. Both have to be accepted (AUDIT 10A P1-1)."""
    content_type = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
    raw = await request.body()
    if not raw:
        return {}
    if content_type in ("application/x-www-form-urlencoded", "multipart/form-data"):
        from urllib.parse import parse_qsl
        return {k: v for k, v in parse_qsl(raw.decode("utf-8", "replace"), keep_blank_values=True)}
    try:
        parsed = json.loads(raw)
    except ValueError:
        return {k: v for k, v in parse_qsl(raw.decode("utf-8", "replace"), keep_blank_values=True)}
    return parsed if isinstance(parsed, dict) else {}


@app.post("/api/payments/webhook")
@app.post("/api/payments/ipn")
async def payment_webhook(request: Request):
    """Unified payment confirmation webhook used by sandbox checkout and live SSLCommerz/bKash IPN.

    In production nothing here is believed until the gateway itself confirms it: an unauthenticated
    body can no longer mark a ride paid, or reverse one (AUDIT 10A P1-1, 10B P1-7).
    """
    body = await _webhook_payload(request)
    gateway_ref = str(body.get("gateway_ref") or body.get("tran_id") or "").strip()
    trx_id = str(body.get("trx_id") or body.get("val_id") or body.get("paymentID") or "").strip()
    status = str(body.get("status") or "paid").strip().lower()
    if status in ("valid", "validated", "success", "completed"):
        status = "paid"
    if not gateway_ref:
        raise HTTPException(422, {"error": "missing_ref", "message": "gateway_ref is required"})
    if status == "refunded":
        # A refund is an ops decision with a paper trail. A public callback cannot make one.
        raise HTTPException(403, {"error": "refund_not_allowed",
                                  "message": "Refunds are recorded by the BloodRide team, not by the gateway"})
    if status not in ("paid", "failed"):
        raise HTTPException(422, {"error": "bad_status", "message": "status must be paid or failed"})

    if config.IS_PRODUCTION:
        async with db.pool.connection() as conn:
            cur = await conn.execute(
                "SELECT amount_bdt, status FROM ride_payment WHERE gateway_ref = %s", (gateway_ref,))
            payment = await cur.fetchone()
        if not payment:
            raise HTTPException(404, {"error": "payment_not_found", "message": "No such payment"})
        verdict = await payments.verify_callback(body, expected_ref=gateway_ref,
                                                expected_amount=payment["amount_bdt"])
        if not verdict["verified"]:
            log.warning("[payments] refused an unverified callback for %s: %s", gateway_ref, verdict["reason"])
            raise HTTPException(402, {"error": "payment_not_verified",
                                      "message": "The payment gateway did not confirm this payment"})
        status = verdict["status"]
        trx_id = verdict.get("trx_id") or trx_id

    async with db.tx() as conn:
        cur = await conn.execute(
            "CALL confirm_ride_payment(%s, %s, %s, NULL)", (gateway_ref, trx_id, status))
        row = await cur.fetchone()
    return {"ok": True, "mission_id": row["p_mission_id"], "status": status, "trx_id": trx_id}


# ---------------------------------------------------------------- health and public config
@app.get("/api/public-config")
async def public_config():
    """What a client needs before it has a session: the address an SMS link should open."""
    return {"public_base_url": config.PUBLIC_BASE_URL}


@app.get("/api/health")
async def health():
    """Backward compatible: ok, postgis, donors, ocr, telegram and the provider names stay. The new
    keys let an operator see, without reading the container, that the clock is Dhaka and that the
    delivery channels are actually configured (AUDIT 10A P3-2)."""
    async def _check():
        async with db.pool.connection(timeout=2.5) as conn:
            cur = await conn.execute(
                """SELECT postgis_lib_version() AS postgis, count(*) AS donors,
                          current_setting('TimeZone') AS timezone""")
            return await cur.fetchone()

    try:
        row = await asyncio.wait_for(_check(), timeout=3.0)
    except Exception as exc:
        raise HTTPException(503, {"ok": False, "error": "db_unavailable"}) from exc
    return {"ok": True, **row, "ocr": slip_check.ocr_available(), "telegram": notify.telegram_enabled(),
            "sms_provider": sms.provider(), "push_provider": push.provider(),
            "sms_configured": sms.configured(), "push_configured": push.configured(),
            "vapid_fingerprint": notify.vapid_fingerprint(),
            "environment": config.ENVIRONMENT}
