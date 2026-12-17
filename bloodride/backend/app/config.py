"""Settings, read from environment variables or backend/.env.

Two rules for this file:
  * every value has a working default for local development, so `./run.sh` needs no .env at all;
  * anything that must never be true in production is checked by production_config_problems(),
    which main.py calls at startup. A production container that is misconfigured refuses to run
    instead of quietly returning OTP codes in an API response.
"""
import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent          # backend/
load_dotenv(BASE_DIR / ".env")


def _flag(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


ENVIRONMENT = os.getenv("ENVIRONMENT", "development").strip().lower()
IS_PRODUCTION = ENVIRONMENT == "production"

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://postgres@localhost:5433/bloodride")
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:3000").rstrip("/")
# The address a donor's phone can open from an SMS. Same host as the site unless a deployment says
# otherwise (an SMS can carry a different public address than the one the web app renders on).
PUBLIC_BASE_URL = os.getenv("PUBLIC_BASE_URL", FRONTEND_URL).rstrip("/")
CORS_ORIGINS = [o.strip().rstrip("/") for o in os.getenv("CORS_ORIGINS", FRONTEND_URL).split(",") if o.strip()]

# Behind Caddy (or any reverse proxy) the client address is in X-Forwarded-For. Trusting that header
# when there is no proxy in front lets a client forge its own address and walk past every rate limit,
# so it is off unless the deployment says otherwise.
TRUST_PROXY_HEADERS = _flag("TRUST_PROXY_HEADERS", False)

UPLOAD_DIR = Path(os.getenv("UPLOAD_DIR", BASE_DIR / "uploads"))
# 5 MB: a phone photo of a slip is 1-3 MB. Anything bigger is a mistake, not a medical document.
MAX_SLIP_BYTES = int(os.getenv("MAX_SLIP_BYTES", str(5 * 1024 * 1024)))

# the search: round 1 alerts the nearest donors within the first radius; if nobody accepts within
# WAVE_MINUTES, the next round alerts more donors further out, up to the last radius.
ALERT_RADII_KM = [float(r) for r in os.getenv("ALERT_RADII_KM", "5,10,20,35").split(",")]
ALERT_RADIUS_KM = ALERT_RADII_KM[0]
ALERT_BATCH = int(os.getenv("ALERT_BATCH", "10"))
WAVE_MINUTES = float(os.getenv("WAVE_MINUTES", "5"))

# ---------------------------------------------------------------- escalation worker
# One idempotent tick every ESCALATION_INTERVAL_SECONDS. The widening threshold is separate from
# WAVE_MINUTES because the background worker is the only thing that widens once it is enabled.
ESCALATION_ENABLED = _flag("ESCALATION_ENABLED", True)
ESCALATION_INTERVAL_SECONDS = int(os.getenv("ESCALATION_INTERVAL_SECONDS", "60"))
ESCALATION_WIDEN_MINUTES = int(os.getenv("ESCALATION_WIDEN_MINUTES", "8"))
ESCALATION_STALL_MINUTES = int(os.getenv("ESCALATION_STALL_MINUTES", "20"))
# A rider who claimed the trip and never confirmed the pickup, with no fresh GPS fix, loses it.
RIDER_PICKUP_TIMEOUT_MINUTES = int(os.getenv("RIDER_PICKUP_TIMEOUT_MINUTES", "25"))
RIDER_GPS_STALE_MINUTES = int(os.getenv("RIDER_GPS_STALE_MINUTES", "15"))

# minutes the hospital has to approve or reject before the BloodRide team is alerted
APPROVAL_MINUTES = {
    "emergency": int(os.getenv("APPROVE_EMERGENCY_MIN", "5")),
    "urgent": int(os.getenv("APPROVE_URGENT_MIN", "15")),
    "scheduled": int(os.getenv("APPROVE_SCHEDULED_MIN", "60")),
}

# sign-in cookie. Secure by default in production (HTTPS only); local dev runs over plain HTTP.
SESSION_COOKIE = "br_session"
SESSION_SECRET = os.getenv("SESSION_SECRET", "").strip()
# Default: Secure in production and whenever the public URL is https, plain in local development.
# An explicit COOKIE_SECURE wins either way, because testing the production stack on SITE_ADDRESS=:80
# (plain HTTP on a laptop) must still be able to sign in.
_COOKIE_SECURE_ENV = os.getenv("COOKIE_SECURE")
if _COOKIE_SECURE_ENV is None or not _COOKIE_SECURE_ENV.strip():
    COOKIE_SECURE = IS_PRODUCTION or FRONTEND_URL.startswith("https://")
else:
    COOKIE_SECURE = _COOKIE_SECURE_ENV.strip().lower() in ("1", "true", "yes", "on")

# web push (VAPID keys are generated on first run if missing). A deployment can supply the pair
# from its secret store instead; the public key is what pushManager.subscribe needs.
VAPID_DIR = Path(os.getenv("VAPID_DIR", BASE_DIR / ".vapid"))
VAPID_SUBJECT = os.getenv("VAPID_SUBJECT", "mailto:alerts@bloodride.invalid")
VAPID_PUBLIC_KEY = os.getenv("VAPID_PUBLIC_KEY", "").strip()
VAPID_PRIVATE_KEY = os.getenv("VAPID_PRIVATE_KEY", "").strip()

# Telegram (optional; leave empty to skip)
TELEGRAM_BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN", "")
TELEGRAM_BOT_USERNAME = os.getenv("TELEGRAM_BOT_USERNAME", "")
LINK_SECRET = os.getenv("LINK_SECRET", "dev-link-secret")

# OCR: path to tesseract.exe if it is not on PATH
TESSERACT_CMD = os.getenv("TESSERACT_CMD", "")

# Road routing server (override with self-hosted OSRM instance in production)
OSRM_URL = os.getenv(
    "OSRM_URL",
    "https://router.project-osrm.org/route/v1/driving/{},{};{},{}?overview=simplified&geometries=geojson",
)

# ---------------------------------------------------------------- SMS / OTP
# sandbox    - nothing leaves the server, the code is returned to the caller in development only
# ssl_wireless - Bangladesh SSL Wireless (https://sslwireless.com)
# bulksmsbd  - Bangladesh BulkSMSBD (https://bulksmsbd.net)
SMS_PROVIDER = os.getenv("SMS_PROVIDER", "sandbox").strip().lower() or "sandbox"
SSLWIRELESS_API_TOKEN = os.getenv("SSLWIRELESS_API_TOKEN", "")
SSLWIRELESS_SID = os.getenv("SSLWIRELESS_SID", "")
SSLWIRELESS_API_URL = os.getenv("SSLWIRELESS_API_URL", "https://sslwireless.com/api/v3/send-sms")
BULKSMSBD_API_KEY = os.getenv("BULKSMSBD_API_KEY", "")
BULKSMSBD_SENDER_ID = os.getenv("BULKSMSBD_SENDER_ID", "")
BULKSMSBD_API_URL = os.getenv("BULKSMSBD_API_URL", "https://bulksmsbd.net/api/smsapi")

OTP_TTL_SECONDS = int(os.getenv("OTP_TTL_SECONDS", "300"))          # 5 minutes
OTP_RESEND_SECONDS = int(os.getenv("OTP_RESEND_SECONDS", "60"))     # resend cooldown
OTP_MAX_ATTEMPTS = int(os.getenv("OTP_MAX_ATTEMPTS", "5"))
# In development the API may hand the code back so a demo works without an SMS account. In
# production this is forced off, and the boot guard refuses to start if the variable says otherwise.
SMS_DEBUG_RETURN_OTP = False if IS_PRODUCTION else _flag("SMS_DEBUG_RETURN_OTP", True)

# ---------------------------------------------------------------- push
# sandbox - structured log line + database event, no external call
# fcm     - Firebase Cloud Messaging HTTP v1 with a service account
PUSH_PROVIDER = os.getenv("PUSH_PROVIDER", "sandbox").strip().lower() or "sandbox"
FCM_PROJECT_ID = os.getenv("FCM_PROJECT_ID", "")
FCM_SERVICE_ACCOUNT_JSON = os.getenv("FCM_SERVICE_ACCOUNT_JSON", "")   # path to the service account file

# ---------------------------------------------------------------- payments
PAYMENT_PROVIDER = os.getenv("PAYMENT_PROVIDER", "sandbox").strip().lower() or "sandbox"

# ---------------------------------------------------------------- rate limits
# A sliding window in process memory: enough for one API container, no Redis to operate. The values
# are per key (IP, or IP+phone, or phone) and can be tuned from the environment without a deploy.
RATE_LIMIT_ENABLED = _flag("RATE_LIMIT_ENABLED", True)
RATE_LIMIT_LOGIN = int(os.getenv("RATE_LIMIT_LOGIN", "15"))
RATE_LIMIT_LOGIN_WINDOW = float(os.getenv("RATE_LIMIT_LOGIN_WINDOW", "60"))
RATE_LIMIT_OTP_PHONE = int(os.getenv("RATE_LIMIT_OTP_PHONE", "5"))
RATE_LIMIT_OTP_IP = int(os.getenv("RATE_LIMIT_OTP_IP", "15"))
RATE_LIMIT_OTP_WINDOW = float(os.getenv("RATE_LIMIT_OTP_WINDOW", "300"))
RATE_LIMIT_REQUESTS = int(os.getenv("RATE_LIMIT_REQUESTS", "10"))
RATE_LIMIT_REQUESTS_WINDOW = float(os.getenv("RATE_LIMIT_REQUESTS_WINDOW", "600"))
RATE_LIMIT_CODE_ENTRY = int(os.getenv("RATE_LIMIT_CODE_ENTRY", "20"))
RATE_LIMIT_CODE_ENTRY_WINDOW = float(os.getenv("RATE_LIMIT_CODE_ENTRY_WINDOW", "60"))

# ---------------------------------------------------------------- production guard
# Passwords/secrets that exist in the repository, in a demo script or in a tutorial. None of them
# may be a production session secret.
WEAK_SESSION_SECRETS = {
    "", "secret", "change-me", "change-this-too", "changeme", "dev", "development",
    "dev-link-secret", "test", "bloodride", "bloodride-secret", "sprint2-login", "bloodride123",
}


def _truthy(raw: str | None) -> bool:
    return (raw or "").strip().lower() in ("1", "true", "yes", "on")


def production_config_problems(env: dict | None = None) -> list[str]:
    """Everything that must be fixed before this process may serve production traffic.

    Reads the mapping it is given (os.environ by default) rather than the module constants, so the
    guard reflects the container's real environment and can be tested without a re-import.
    """
    values = os.environ if env is None else env
    if (values.get("ENVIRONMENT") or "development").strip().lower() != "production":
        return []
    problems: list[str] = []

    secret = (values.get("SESSION_SECRET") or "").strip()
    if not secret:
        problems.append("SESSION_SECRET is missing: set a random 32+ character value")
    elif len(secret) < 32:
        problems.append("SESSION_SECRET is shorter than 32 characters")
    elif secret.lower() in WEAK_SESSION_SECRETS or any(
            secret.lower().startswith(weak) for weak in WEAK_SESSION_SECRETS if len(weak) >= 8):
        # "change-this-too-and-make-it-long-enough" is still the tutorial value with padding
        problems.append("SESSION_SECRET is a known default value")

    if _truthy(values.get("SMS_DEBUG_RETURN_OTP")):
        problems.append("SMS_DEBUG_RETURN_OTP must be false when ENVIRONMENT=production")

    database_url = (values.get("DATABASE_URL") or "").strip()
    if database_url.startswith("postgresql://") and "@" in database_url:
        userinfo = database_url.split("://", 1)[1].split("@", 1)[0]
        if userinfo.split(":", 1)[0] == "postgres" and ":" not in userinfo:
            problems.append("DATABASE_URL connects as postgres with no password")

    return problems
