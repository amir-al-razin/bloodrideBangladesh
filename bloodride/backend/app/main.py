"""BloodRide API. Run:  uvicorn app.main:app --reload --port 8000  (from backend/)."""
import asyncio
from collections import defaultdict, deque
import logging
import os
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from . import db, notify, search, slip_check
from .config import CORS_ORIGINS
from .routes import admin, alerts, auth, donors, leader, ops, requests, rider, staff, track

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await db.pool.open(wait=True)
    tasks = [asyncio.create_task(notify.telegram_poller()), asyncio.create_task(search.loop())]
    yield
    for t in tasks:
        t.cancel()
    await db.pool.close()


app = FastAPI(title="BloodRide API", version="0.2.0-stage1", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])

# Lightweight per-IP rate limiter for public write endpoints (0-cost, no Redis needed).
_RATE_BUCKETS: dict[tuple[str, str], deque[float]] = defaultdict(deque)
_RATE_RULES: dict[tuple[str, str], tuple[int, float]] = {
    ("POST", "/api/auth/login"): (30, 60.0),
    ("POST", "/api/auth/signup"): (15, 60.0),
    ("POST", "/api/requests"): (20, 60.0),
}


@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    if os.getenv("DISABLE_RATE_LIMIT") != "1":
        rule = _RATE_RULES.get((request.method, request.url.path))
        if rule:
            limit, window = rule
            ip = (request.headers.get("cf-connecting-ip")
                  or (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
                  or (request.client.host if request.client else "unknown"))
            key = (ip, request.url.path)
            now = time.monotonic()
            bucket = _RATE_BUCKETS[key]
            while bucket and now - bucket[0] > window:
                bucket.popleft()
            if len(bucket) >= limit:
                return JSONResponse(
                    status_code=429,
                    content={"detail": {"error": "rate_limited", "message": "Too many requests. Please wait a minute."}},
                )
            bucket.append(now)
    return await call_next(request)

for r in (auth, requests, track, alerts, donors, rider, staff, admin, ops, leader):
    app.include_router(r.router)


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
    return {"ok": True, **row, "ocr": slip_check.ocr_available(), "telegram": notify.telegram_enabled()}
