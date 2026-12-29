"""Sliding-window rate limiting for the endpoints that cost money, send SMS or are worth guessing.

Why in process memory and not Redis: one API container serves this pilot, and a limiter that needs
a second service to be up is a limiter that silently stops working the day that service is down.
The trade is documented: with two API replicas each replica counts separately, so the effective
limit is (limit x replicas). Move to Redis before scaling out. What this module must never do is
grow without a bound, so the bucket map is an OrderedDict with a hard ceiling and a sweep.

The rules are keyed by what the attacker has to change to get a new bucket:
  * login             IP + phone   (15 / 60 s)  a spray from one address and a spray at one number
                      IP           (30 / 60 s)  ...and a spray across many numbers from one address
  * OTP request       phone        ( 5 / 300 s) a real phone cannot receive more anyway
                      IP           (15 / 300 s) a script cannot mass-text the country
  * OTP verify        phone        (10 / 300 s) guessing a six-digit code is not a strategy
                      IP           (30 / 60 s)
  * new request       IP           (10 / 600 s) a family sends one slip, not ten
  * family payment    IP           ( 5 / 600 s) a card-testing script is the reason this exists
  * gateway webhook   IP           (60 / 60 s)  a gateway retries; it does not flood
  * push token        IP           (20 / 60 s)  registering a subscription is cheap but not free
  * PIN entry         IP           (20 / 60 s)  the database lockout (BR039) is the real gate

The numbers and windows are read from app.config on every call, so a test (or an operator with a
different environment) can change them without re-importing the module.
"""
from __future__ import annotations

import ipaddress
import json
import time
from collections import OrderedDict, deque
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
# the same address never eat each other's budget. Ordered so the least recently used is the first
# to go when the map hits its ceiling: an attacker rotating addresses cannot grow it forever.
_BUCKETS: OrderedDict[tuple[str, str], deque[float]] = OrderedDict()
_MAX_BUCKETS = 50_000
_LAST_SWEEP = 0.0
_SWEEP_INTERVAL = 300.0


def _demo() -> bool:
    """One-laptop demo (DEMO_MODE), honoured in development only."""
    return config.DEMO_MODE and config.ENVIRONMENT == "development"


def _exact_rules(method: str, path: str) -> tuple[Rule, ...] | None:
    if method != "POST":
        return None
    if path == "/api/auth/login":
        if _demo():
            return None                 # a presenter switching accounts must not meet a 429
        return (Rule("auth.login", config.RATE_LIMIT_LOGIN, config.RATE_LIMIT_LOGIN_WINDOW,
                     "ip_phone", True),
                Rule("auth.login_ip", 30, 60.0, "ip"))
    if path == "/api/auth/signup":
        return (Rule("auth.signup", 15, 60.0, "ip"),)
    if path == "/api/auth/otp/request":
        return (Rule("otp.phone", config.RATE_LIMIT_OTP_PHONE, config.RATE_LIMIT_OTP_WINDOW,
                     "phone", True),
                Rule("otp.ip", config.RATE_LIMIT_OTP_IP, config.RATE_LIMIT_OTP_WINDOW, "ip"))
    if path == "/api/auth/otp/verify":
        return (Rule("otp.verify.phone", 10, 300.0, "phone", True),
                Rule("otp.verify.ip", 30, 60.0, "ip"))
    if path == "/api/requests":
        return (Rule("requests.ip", config.RATE_LIMIT_REQUESTS, config.RATE_LIMIT_REQUESTS_WINDOW,
                     "ip"),)
    if path in ("/api/payments/webhook", "/api/payments/ipn"):
        return (Rule("payments.webhook.ip", 60, 60.0, "ip"),)
    if path in ("/api/devices/push-token", "/api/push/subscribe"):
        return (Rule("push.register.ip", 20, 60.0, "ip"),)
    return None


# suffix rules: the identity is in the path (a mission id, a tracking token), the bucket is the address
def _suffix_rules(method: str, path: str) -> tuple[Rule, ...] | None:
    if method != "POST":
        return None
    pin = Rule("pin.ip", config.RATE_LIMIT_CODE_ENTRY, config.RATE_LIMIT_CODE_ENTRY_WINDOW, "ip")
    if path.endswith("/pay"):
        return (Rule("track.pay.ip", 5, 600.0, "ip"),)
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


def _trusted_networks() -> tuple[ipaddress.IPv4Network | ipaddress.IPv6Network, ...]:
    """TRUSTED_PROXY_CIDRS, parsed once per call. A bad entry is ignored, not fatal: a typo in one
    line must not take the API down."""
    networks = []
    for raw in config.TRUSTED_PROXY_CIDRS:
        try:
            networks.append(ipaddress.ip_network(raw, strict=False))
        except ValueError:
            continue
    return tuple(networks)


def _address(raw: str | None):
    try:
        return ipaddress.ip_address((raw or "").strip().strip("[]"))
    except ValueError:
        return None


def _forwarded_ip(request: Request, trusted) -> str:
    """The rightmost address in X-Forwarded-For that is not one of our own proxies.

    A proxy appends, so the list reads "client, proxy1, proxy2". Walking from the right and
    stopping at the first untrusted hop gives the real client even when the client forges the left
    end of the header. With no TRUSTED_PROXY_CIDRS configured the previous behaviour is kept (the
    leftmost entry), because that is what a single-proxy laptop setup assumes.
    """
    entries = [p.strip() for p in (request.headers.get("x-forwarded-for") or "").split(",") if p.strip()]
    peer = request.client.host if request.client else ""
    if not entries:
        return (request.headers.get("x-real-ip") or "").strip() or peer or "unknown"
    if not trusted:
        return entries[0]
    chain = entries + ([peer] if peer else [])
    for candidate in reversed(chain):
        address = _address(candidate)
        if address is None:
            continue
        if any(address in network for network in trusted):
            continue
        return candidate
    return entries[0]


def client_ip(request: Request) -> str:
    """The caller's address. X-Forwarded-For is honoured only when TRUST_PROXY_HEADERS is on,
    because without a proxy in front any client can send that header and forge its identity."""
    if config.TRUST_PROXY_HEADERS:
        forwarded = _forwarded_ip(request, _trusted_networks())
        if forwarded:
            return forwarded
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


def _evict(now: float) -> None:
    """Keep the map bounded and periodically drop stale buckets even before hitting _MAX_BUCKETS."""
    global _LAST_SWEEP
    should_sweep = len(_BUCKETS) > _MAX_BUCKETS or (now - _LAST_SWEEP >= _SWEEP_INTERVAL and bool(_BUCKETS))
    if not should_sweep:
        return
    _LAST_SWEEP = now
    longest = max(
        (config.RATE_LIMIT_LOGIN_WINDOW, config.RATE_LIMIT_OTP_WINDOW, config.RATE_LIMIT_REQUESTS_WINDOW,
         config.RATE_LIMIT_CODE_ENTRY_WINDOW, 600.0),
    )
    for key in list(_BUCKETS.keys()):
        bucket = _BUCKETS[key]
        while bucket and now - bucket[0] > longest:
            bucket.popleft()
        if not bucket:
            _BUCKETS.pop(key, None)
    while len(_BUCKETS) > _MAX_BUCKETS:
        _BUCKETS.popitem(last=False)


def check_phone(rule_name: str, phone: str, limit: int | None = None, window: float | None = None) -> Hit | None:
    """Apply a per-phone sliding window (used by multipart endpoints like POST /api/requests)."""
    if not config.RATE_LIMIT_ENABLED or not phone or _demo():
        return None                     # rehearsals reuse one family number
    lim = config.RATE_LIMIT_REQUESTS_PHONE if limit is None else limit
    win = config.RATE_LIMIT_REQUESTS_WINDOW if window is None else window
    rule = Rule(rule_name, lim, win, "phone", False)
    now = time.monotonic()
    _evict(now)
    bucket_key = (phone, rule_name)
    bucket = _BUCKETS.get(bucket_key)
    if bucket is not None:
        while bucket and now - bucket[0] > win:
            bucket.popleft()
        if len(bucket) >= lim:
            retry_after = max(1, int(round(win - (now - bucket[0]))))
            return Hit(rule, retry_after)
    else:
        bucket = _BUCKETS[bucket_key] = deque()
    bucket.append(now)
    _BUCKETS.move_to_end(bucket_key)
    return None


def check(method: str, path: str, ip: str, phone: str = "") -> Hit | None:
    """Record one hit and report the rule that is now over its limit, if any."""
    if not config.RATE_LIMIT_ENABLED:
        return None
    rules = match_rule(method, path)
    if not rules:
        return None
    now = time.monotonic()
    _evict(now)
    for rule in rules:
        key = _bucket_key(rule.scope, ip, phone)
        if not key:
            continue
        bucket = _BUCKETS.get((key, rule.name))
        if bucket is None:
            continue
        while bucket and now - bucket[0] > rule.window:
            bucket.popleft()
        if len(bucket) >= rule.limit:
            retry_after = max(1, int(round(rule.window - (now - bucket[0]))))
            return Hit(rule, retry_after)
    # only count a request that was allowed, so a blocked client does not extend its own window
    for rule in rules:
        key = _bucket_key(rule.scope, ip, phone)
        if not key:
            continue
        bucket = _BUCKETS.get((key, rule.name))
        if bucket is None:
            if len(_BUCKETS) >= _MAX_BUCKETS:
                _evict(now)
            bucket = _BUCKETS[(key, rule.name)] = deque()
        bucket.append(now)
        _BUCKETS.move_to_end((key, rule.name))
    return None


def reset_rate_limits() -> None:
    """Empty every window. Used by tests and by an operator who needs to unblock a demo."""
    _BUCKETS.clear()


def bucket_count() -> int:
    """How many windows are being held. A test asserts the ceiling, an operator can watch it."""
    return len(_BUCKETS)


def _message(rule: Rule) -> str:
    if rule.name.startswith("otp"):
        return "Too many verification codes. Wait a few minutes and try again."
    if rule.name.startswith("pin"):
        return "Too many code attempts. Wait a minute and try again."
    if rule.name.startswith("requests"):
        return "Too many requests from this connection. Wait ten minutes and try again."
    if rule.name.startswith("track.pay"):
        return "Too many payment attempts. Wait ten minutes and try again."
    if rule.name.startswith("push.register"):
        return "Too many notification registrations from this connection. Wait a minute."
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
