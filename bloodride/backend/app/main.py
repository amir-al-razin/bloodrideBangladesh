"""BloodRide API. Run:  uvicorn app.main:app --reload --port 8000  (from backend/)."""
import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from . import config, db, escalation, events, notify, push, ratelimit, search, slip_check, sms
from .config import CORS_ORIGINS
from .routes import (admin, alerts, auth, dev_sandbox, devices, donors, leader, ops, requests,
                     rider, staff, track)
from .routes.push import router as push_router

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
log = logging.getLogger("bloodride.main")

# Emission order in main() and the middleware below: rate limit first (cheap, and it must answer a
# 429 before any database work), then security headers on every response including that 429.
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
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"],
                   expose_headers=["Retry-After"])


def _match_rate_rule(method: str, path: str):
    """Kept for callers that ask main what the limiter does. The rules live in ratelimit.py."""
    rules = ratelimit.match_rule(method, path)
    if not rules:
        return None
    first = rules[0]
    return first.name, first.limit, first.window


@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    return await ratelimit.middleware(request, call_next)


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    for name, value in _SECURITY_HEADERS.items():
        response.headers.setdefault(name, value)
    return response


for r in (auth, requests, track, alerts, donors, rider, staff, admin, ops, leader, devices):
    app.include_router(r.router)
app.include_router(push_router)

# The dev sandbox is a local testing surface, never part of a deployment: it exists only when this
# process is not production, and each of its routes checks again on every call (routes/dev_sandbox).
if not config.IS_PRODUCTION:
    app.include_router(dev_sandbox.router)
    log.info("dev sandbox mounted at /api/dev (ENVIRONMENT=%s)", config.ENVIRONMENT)


@app.post("/api/payments/webhook")
async def payment_webhook(body: dict):
    """Unified payment confirmation webhook used by sandbox checkout and live SSLCommerz/bKash IPN."""
    gateway_ref = (body.get("gateway_ref") or body.get("tran_id") or "").strip()
    trx_id = (body.get("trx_id") or body.get("val_id") or "").strip()
    status = (body.get("status") or "paid").strip().lower()
    if status in ("valid", "validated", "success", "completed"):
        status = "paid"
    if not gateway_ref:
        raise HTTPException(422, {"error": "missing_ref", "message": "gateway_ref is required"})
    async with db.tx() as conn:
        cur = await conn.execute(
            "CALL confirm_ride_payment(%s, %s, %s, NULL)", (gateway_ref, trx_id, status))
        row = await cur.fetchone()
    return {"ok": True, "mission_id": row["p_mission_id"], "status": status, "trx_id": trx_id}


@app.get("/api/health")
async def health():
    async def _check():
        async with db.pool.connection(timeout=2.5) as conn:
            cur = await conn.execute("SELECT postgis_lib_version() AS postgis, count(*) AS donors FROM donor")
            return await cur.fetchone()

    try:
        row = await asyncio.wait_for(_check(), timeout=3.0)
    except Exception as exc:
        raise HTTPException(503, {"ok": False, "error": "db_unavailable"}) from exc
    return {"ok": True, **row, "ocr": slip_check.ocr_available(), "telegram": notify.telegram_enabled(),
            "sms_provider": sms.provider(), "push_provider": push.provider(),
            "environment": config.ENVIRONMENT}
