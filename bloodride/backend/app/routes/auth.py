"""Sign in, sign out, who am I, donor sign-up, phone verification and password changes."""
import re
from typing import Literal

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response
import psycopg
from pydantic import BaseModel, Field

from .. import config, db, sms
from ..auth import any_user
from ..config import SESSION_COOKIE

router = APIRouter(prefix="/api/auth")
GROUPS = db.GROUPS
# Shared passwords from the seed and the sprint scripts. Never acceptable as a real password.
DEMO_PASSWORDS = {"bloodride123", "sprint2-login"}
OTP_PURPOSES = ("verify_phone", "login")


def clean_phone(phone: str) -> str:
    phone = re.sub(r"[\s-]", "", phone).removeprefix("+88")
    if not re.fullmatch(r"01[3-9]\d{8}", phone):
        raise HTTPException(422, {"error": "bad_phone", "message": "Enter an 11-digit mobile number, like 01712345678"})
    return phone


class Login(BaseModel):
    phone: str
    password: str


class Signup(BaseModel):
    full_name: str = Field(min_length=2, max_length=80)
    phone: str
    password: str = Field(min_length=8, max_length=100)
    blood_group: str
    lat: float = Field(ge=db.BD_LAT_MIN, le=db.BD_LAT_MAX)          # inside Bangladesh
    lng: float = Field(ge=db.BD_LNG_MIN, le=db.BD_LNG_MAX)
    community_id: int | None = None
    invite_code: str | None = None                 # joins a circle, and records who vouched
    health_yes: list[str] = []                     # the question keys the donor said yes to


class OtpRequest(BaseModel):
    phone: str
    purpose: Literal["verify_phone", "login"] = "verify_phone"


class OtpVerify(BaseModel):
    phone: str
    code: str = Field(min_length=4, max_length=8)
    purpose: Literal["verify_phone", "login"] = "verify_phone"


class ChangePassword(BaseModel):
    current_password: str = Field(min_length=1, max_length=100)
    new_password: str = Field(min_length=8, max_length=100)


async def _open_session(response: Response, phone: str, password: str) -> dict:
    async with db.tx() as conn:
        cur = await conn.execute("SELECT * FROM start_session(%s, %s)", (phone, password))
        row = await cur.fetchone()
    _set_session_cookie(response, row["token"])
    return {"user_id": row["user_id"], "account_type": row["account_type"]}


def _set_session_cookie(response: Response, token: str) -> None:
    # read at call time, not at import time: a test can turn Secure off for plain-HTTP local runs
    response.set_cookie(SESSION_COOKIE, token, max_age=30 * 24 * 3600, httponly=True,
                        samesite="lax", secure=config.COOKIE_SECURE, path="/")


@router.post("/login")
async def login(body: Login, response: Response):
    return await _open_session(response, clean_phone(body.phone), body.password)


@router.post("/logout")
async def logout(response: Response, br_session: str | None = Cookie(None)):
    if br_session:
        async with db.tx() as conn:
            await conn.execute("DELETE FROM user_session WHERE token = %s", (br_session,))
    response.delete_cookie(SESSION_COOKIE, path="/")
    return {"signed_out": True}


@router.get("/me")
async def me(user: dict = Depends(any_user)):
    return user


@router.post("/signup", status_code=201)
async def signup(body: Signup, response: Response):
    phone = clean_phone(body.phone)
    if body.password.strip().lower() in DEMO_PASSWORDS | {"password", "12345678"}:
        raise HTTPException(422, {"error": "weak_password",
                                  "message": "Choose a password that is not a shared demo password"})
    if body.blood_group not in GROUPS:
        raise HTTPException(422, {"error": "bad_blood_group", "message": "Choose your blood group"})
    async with db.tx() as conn:
        try:
            cur = await conn.execute(
                "CALL register_donor(%s, %s, %s, %s, %s, %s, %s, %s, NULL)",
                (body.full_name.strip(), phone, body.password, body.blood_group,
                 body.lat, body.lng, body.community_id, body.invite_code))
            uid = (await cur.fetchone())["p_user_id"]
        except psycopg.Error as exc:
            if exc.sqlstate == "BR018":
                raise HTTPException(422, {"error": "invite_bad",
                                          "message": "That invite code is not valid any more"}) from exc
            if exc.sqlstate == "BR014":
                raise HTTPException(409, {"error": "phone_taken",
                                          "message": "That number already has an account"}) from exc
            if exc.sqlstate == "BR015":
                raise HTTPException(403, {"error": "phone_blocked",
                                          "message": "This number is blocked"}) from exc
            raise
        # The questionnaire is answered at sign-up, and only the verdict is kept.
        await conn.execute("CALL set_health_verdict(%s::int, %s::text[], NULL)", (uid, body.health_yes))
    return await _open_session(response, phone, body.password)


# ---------------------------------------------------------------- phone verification (OTP)
@router.post("/otp/request")
async def request_otp(body: OtpRequest):
    """Send a 6-digit code. The code lives for 5 minutes, and a second request inside 60 seconds is
    refused with Retry-After. In development the sandbox provider returns the code so a demo works
    without an SMS account; a production deployment never does."""
    phone = clean_phone(body.phone)
    result = await sms.request_otp(phone, body.purpose)
    if result.get("cooldown"):
        retry_after = max(1, int(result.get("retry_after") or config.OTP_RESEND_SECONDS))
        raise HTTPException(
            429,
            {"error": "otp_cooldown",
             "message": f"Wait {retry_after} seconds before asking for another code",
             "retry_after": retry_after},
            headers={"Retry-After": str(retry_after)})
    if not result.get("sent"):
        if result.get("error") == "sms_provider_misconfigured":
            raise HTTPException(503, {"error": "sms_not_configured",
                                      "message": "SMS delivery is not configured on this server."})
        raise HTTPException(503, {"error": "sms_failed",
                                  "message": "The SMS could not be sent. Try again in a moment."})
    result.pop("otp_id", None)
    code = result.pop("_code", None)
    if code and sms.dev_otp_allowed():
        result["dev_otp"] = code                    # development only; see sms.dev_otp_allowed
    result["purpose"] = body.purpose
    result["environment"] = config.ENVIRONMENT
    return result


@router.post("/otp/verify")
async def verify_otp(body: OtpVerify, response: Response):
    """Check a code. A verified login code opens the same 30-day session a password would."""
    phone = clean_phone(body.phone)
    result = await sms.verify_otp(phone, body.purpose, body.code.strip())
    if result["locked"]:
        raise HTTPException(423, {"error": "otp_locked",
                                  "message": "Too many wrong codes. Request a new code and try again.",
                                  "attempts": result["attempts"]})
    if not result["verified"]:
        raise HTTPException(400, {"error": "otp_invalid",
                                  "message": "That code is wrong or has expired. Request a new one.",
                                  "attempts": result["attempts"]})

    payload = {"verified": True, "phone": sms.mask_phone(phone), "phone_verified": True,
               "signed_in": False}
    if body.purpose == "login":
        if result["user_id"] is None:
            raise HTTPException(404, {"error": "no_account",
                                      "message": "That number has no BloodRide account yet"})
        async with db.tx() as conn:
            cur = await conn.execute("SELECT * FROM start_otp_session(%s)", (phone,))
            row = await cur.fetchone()
        _set_session_cookie(response, row["token"])
        payload.update({"signed_in": True, "user_id": row["user_id"],
                        "account_type": row["account_type"]})
    return payload


# ---------------------------------------------------------------- password changes
@router.post("/change-password")
async def change_password(
    body: ChangePassword,
    user: dict = Depends(any_user),
    br_session: str | None = Cookie(None),
):
    """Set a real password. The current one is required, the shared demo ones are refused."""
    new = body.new_password
    if len(new) < 8:
        raise HTTPException(422, {"error": "weak_password", "message": "Use at least 8 characters"})
    if new.lower() in DEMO_PASSWORDS:
        raise HTTPException(422, {"error": "weak_password",
                                  "message": "That is a shared demo password. Choose your own."})
    if new == body.current_password:
        raise HTTPException(422, {"error": "weak_password",
                                  "message": "The new password must be different from the current one"})
    async with db.tx() as conn:
        cur = await conn.execute("SELECT change_password(%s, %s, %s, %s) AS changed",
                                 (user["user_id"], body.current_password, new, br_session))
        row = await cur.fetchone()
    return {"changed": bool(row["changed"]), "must_change_password": False,
            "phone_verified": bool(user.get("phone_verified"))}
