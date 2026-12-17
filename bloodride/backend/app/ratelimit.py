"""Sliding-window rate limiting for the endpoints that cost money, send SMS or are worth guessing.

Why in process memory and not Redis: one API container serves this pilot, and a limiter that needs
a second service to be up is a limiter that silently stops working the day that service is down.
The trade is documented: with two API replicas each replica counts separately, so the effective
limit is (limit x replicas). Move to Redis before scaling out.

The rules are keyed by what the attacker has to change to get a new bucket:
  * login             IP + phone   (15 / 60 s)  a spray from one IP and a spray at one number
  * OTP request       phone        ( 5 / 300 s) a real phone cannot receive more anyway
                      IP           (15 / 300 s) a script cannot mass-text the country
  * new request       IP           (10 / 600 s) a family sends one slip, not ten
  * PIN entry         IP           (20 / 60 s)  the database lockout (BR039) is the real gate

The numbers and windows are read from app.config on every call, so a test (or an operator with a
different environment) can change them without re-importing the module.
"""
from __future__ import annotations

import json
import time
from collections import defaultdict, deque
from dataclasses import dataclass

from fastapi import Request
from fastapi.responses import JSONResponse

from . import config


@dataclass(frozen=True)
class Rule:
    name: str
    limit: int
    window: float
    scope: str                 # "ip", "ip_phone" or "phone"
    needs_body: bool = False   # read the JSON body to find the phone number


@dataclass(frozen=True)
class Hit:
    rule: Rule
    retry_after: int


# The window buckets. Keys are (scope value, rule name), so a login attempt and an OTP request from
# the same address never eat each other's budget.
_BUCKETS: dict[tuple[str, str], deque[float]] = defaultdict(deque)


def _exact_rules(method: str, path: str) -> tuple[Rule, ...] | None:
    if method != "POST":
        return None
    if path == "/api/auth/login":
        return (Rule("auth.login", config.RATE_LIMIT_LOGIN, config.RATE_LIMIT_LOGIN_WINDOW,
                     "ip_phone", True),)
    if path == "/api/auth/signup":
        return (Rule("auth.signup", 15, 60.0, "ip"),)
    if path == "/api/auth/otp/request":
        return (Rule("otp.phone", config.RATE_LIMIT_OTP_PHONE, config.RATE_LIMIT_OTP_WINDOW,
                     "phone", True),
                Rule("otp.ip", config.RATE_LIMIT_OTP_IP, config.RATE_LIMIT_OTP_WINDOW, "ip"))
    if path == "/api/requests":
        return (Rule("requests.ip", config.RATE_LIMIT_REQUESTS, config.RATE_LIMIT_REQUESTS_WINDOW,
                     "ip"),)
    return None


# suffix rules: the identity is in the path (a mission id), the bucket is the address
def _suffix_rules(method: str, path: str) -> tuple[Rule, ...] | None:
    if method != "POST":
        return None
    pin = Rule("pin.ip", config.RATE_LIMIT_CODE_ENTRY, config.RATE_LIMIT_CODE_ENTRY_WINDOW, "ip")
    if path.endswith("/messages"):
        return (Rule("messages.ip", 30, 60.0, "ip"),)
    if path.endswith("/call-me"):
        return (Rule("call-me.ip", 10, 60.0, "ip"),)
    if path.endswith(("/pickup", "/drop-off", "/dropoff", "/arrival")):
        return (pin,)
    return None


def match_rule(method: str, path: str):
    """The rules for this method and path, or None. Kept as a function because tests and the
    middleware both ask the same question: is this endpoint limited, and by how much?"""
    return _exact_rules(method, path) or _suffix_rules(method, path)


def client_ip(request: Request) -> str:
    """The caller's address. X-Forwarded-For is honoured only when TRUST_PROXY_HEADERS is on,
    because without a proxy in front any client can send that header and forge its identity."""
    if config.TRUST_PROXY_HEADERS:
        forwarded = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
        if forwarded:
            return forwarded
        real_ip = (request.headers.get("x-real-ip") or "").strip()
        if real_ip:
            return real_ip
        cf = (request.headers.get("cf-connecting-ip") or "").strip()
        if cf:
            return cf
    return request.client.host if request.client else "unknown"


async def _phone_from_body(request: Request) -> str:
    try:
        raw = await request.body()          # cached by Starlette, so the route can read it again
        if not raw:
            return ""
        phone = json.loads(raw).get("phone") or ""
        return str(phone).strip()
    except Exception:                       # a malformed body is the route's problem, not ours
        return ""


def _bucket_key(scope: str, ip: str, phone: str) -> str | None:
    if scope == "ip":
        return ip
    if scope == "phone":
        return phone or None
    return f"{ip}|{phone or 'unknown'}"


def check(method: str, path: str, ip: str, phone: str = "") -> Hit | None:
    """Record one hit and report the rule that is now over its limit, if any."""
    if not config.RATE_LIMIT_ENABLED:
        return None
    rules = match_rule(method, path)
    if not rules:
        return None
    now = time.monotonic()
    for rule in rules:
        key = _bucket_key(rule.scope, ip, phone)
        if not key:
            continue
        bucket = _BUCKETS[(key, rule.name)]
        while bucket and now - bucket[0] > rule.window:
            bucket.popleft()
        if len(bucket) >= rule.limit:
            retry_after = max(1, int(round(rule.window - (now - bucket[0]))))
            return Hit(rule, retry_after)
    # only count a request that was allowed, so a blocked client does not extend its own window
    for rule in rules:
        key = _bucket_key(rule.scope, ip, phone)
        if key:
            _BUCKETS[(key, rule.name)].append(now)
    return None


def reset_rate_limits() -> None:
    """Empty every window. Used by tests and by an operator who needs to unblock a demo."""
    _BUCKETS.clear()


def _message(rule: Rule) -> str:
    if rule.name.startswith("otp"):
        return "Too many verification codes. Wait a few minutes and try again."
    if rule.name.startswith("pin"):
        return "Too many code attempts. Wait a minute and try again."
    if rule.name.startswith("requests"):
        return "Too many requests from this connection. Wait ten minutes and try again."
    return "Too many attempts. Wait a minute and try again."


async def middleware(request: Request, call_next):
    """The ASGI middleware installed by main.py. 429 carries Retry-After, so a client can wait."""
    if not config.RATE_LIMIT_ENABLED:
        return await call_next(request)
    rules = match_rule(request.method, request.url.path)
    if rules:
        ip = client_ip(request)
        phone = ""
        if any(r.needs_body for r in rules):
            phone = await _phone_from_body(request)
            if phone:
                phone = phone.removeprefix("+88").replace(" ", "").replace("-", "")
        hit = check(request.method, request.url.path, ip, phone)
        if hit:
            return JSONResponse(
                status_code=429,
                content={"detail": {
                    "error": "rate_limited",
                    "message": _message(hit.rule),
                    "retry_after": hit.retry_after,
                }},
                headers={"Retry-After": str(hit.retry_after)},
            )
    return await call_next(request)
