"""Wave 4A production hardening: OTP, password changes, push tokens, rate limits, upload safety,
security headers, the production boot guard, and the 1/1/1 pilot database.

The API-level tests drive the real FastAPI app over ASGI (middleware included, so the rate limiter
and the security headers are the ones production uses) against the throwaway test database.
Everything this file creates is removed afterwards.
"""
import asyncio
import os
import subprocess
import uuid
from datetime import datetime, timedelta
from pathlib import Path

import httpx
import psycopg
from fastapi import FastAPI
from fastapi.testclient import TestClient
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

import conftest
from app import config, main, ratelimit, sms

ROOT = Path(__file__).resolve().parents[2]          # bloodride/
PILOT_DB = "bloodride_pilot_test"

# a valid 1x1 PNG, byte for byte (the demo scripts generate the same file)
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d494844520000000100000001080200000090"
    "7753de0000000c4944415408d763f8cfc000000301010018dd8db10000"
    "000049454e44ae426082")


def _run(coro):
    return asyncio.run(coro)


def _phone() -> str:
    """A unique 017-prefixed number, so tests never collide with a seeded account."""
    return "017" + str(uuid.uuid4().int)[-8:]


def _create_user(phone: str, password: str = "pilot-test-password-1") -> int:
    with conftest.connect() as c:
        row = c.execute(
            "INSERT INTO app_user (full_name, phone, password_hash, account_type) "
            "VALUES ('Hardening Test', %s, crypt(%s, gen_salt('bf')), 'member') RETURNING user_id",
            (phone, password)).fetchone()
    return row["user_id"]


def _delete_user(phone: str) -> None:
    with conftest.connect() as c:
        c.execute("DELETE FROM app_user WHERE phone = %s", (phone,))


async def _with_app(fn):
    """Run an ASGI scenario with app.db.pool pointed at the throwaway test database."""
    pool = AsyncConnectionPool(conftest.DB, min_size=1, max_size=4, open=False,
                               kwargs={"row_factory": dict_row})
    previous = main.db.pool
    main.db.pool = pool
    await pool.open()
    try:
        transport = httpx.ASGITransport(app=main.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver",
                                     timeout=60) as client:
            return await fn(client)
    finally:
        await pool.close()
        main.db.pool = previous


# ----------------------------------------------------------------------
# 1. OTP: request, development code, lockout, login session
# ----------------------------------------------------------------------
def test_otp_verify_login_and_lockout(monkeypatch):
    monkeypatch.setattr(config, "OTP_RESEND_SECONDS", 0)      # no cooldown wait inside one test
    monkeypatch.setattr(config, "COOKIE_SECURE", False)       # ASGI tests speak plain http
    phone = _phone()
    _create_user(phone)
    try:
        async def scenario(client):
            ratelimit.reset_rate_limits()
            first = await client.post("/api/auth/otp/request",
                                      json={"phone": phone, "purpose": "verify_phone"})
            assert first.status_code == 200, first.text
            body = first.json()
            assert body["sent"] is True
            assert body["expires_in_seconds"] == config.OTP_TTL_SECONDS
            assert body["provider"] == "sandbox"
            code = body["dev_otp"]
            assert len(code) == 6 and code.isdigit()

            # five wrong codes lock the challenge (the counting rule lives in the database)
            wrong_code = "000000" if code != "000000" else "111111"
            for attempt in range(1, 6):
                wrong = await client.post("/api/auth/otp/verify", json={
                    "phone": phone, "code": wrong_code, "purpose": "verify_phone"})
                assert wrong.status_code == (400 if attempt < 5 else 423), wrong.text
            locked = await client.post("/api/auth/otp/verify", json={
                "phone": phone, "code": code, "purpose": "verify_phone"})
            assert locked.status_code == 423, "the right code must not work after the lockout"

            # a fresh code works, and verifying it marks the phone verified in app_user
            second = await client.post("/api/auth/otp/request",
                                       json={"phone": phone, "purpose": "verify_phone"})
            fresh = second.json()["dev_otp"]
            ok = await client.post("/api/auth/otp/verify", json={
                "phone": phone, "code": fresh, "purpose": "verify_phone"})
            assert ok.status_code == 200 and ok.json()["verified"] is True
            assert ok.json()["signed_in"] is False

            # OTP login opens a real session cookie
            login_code = (await client.post("/api/auth/otp/request", json={
                "phone": phone, "purpose": "login"})).json()["dev_otp"]
            signed = await client.post("/api/auth/otp/verify", json={
                "phone": phone, "code": login_code, "purpose": "login"})
            assert signed.status_code == 200 and signed.json()["signed_in"] is True
            me = await client.get("/api/auth/me")
            assert me.status_code == 200
            assert me.json()["phone_verified"] is True
            assert me.json()["must_change_password"] is False
            return True

        assert _run(_with_app(scenario)) is True

        with conftest.connect() as c:
            row = c.execute("SELECT phone_verified_at FROM app_user WHERE phone = %s",
                            (phone,)).fetchone()
            assert row["phone_verified_at"] is not None
            attempts = c.execute("SELECT max(attempts) AS a FROM phone_otp WHERE phone = %s",
                                 (phone,)).fetchone()["a"]
            assert attempts == 5
    finally:
        _delete_user(phone)


def test_production_never_returns_dev_otp(monkeypatch):
    """The response that would leak a code in production is refused at the source."""
    assert sms.dev_otp_allowed(environment="production", debug_flag=True) is False
    assert sms.dev_otp_allowed(environment="development", debug_flag=True) is True
    assert sms.dev_otp_allowed(environment="development", debug_flag=False) is False

    monkeypatch.setattr(config, "OTP_RESEND_SECONDS", 0)
    monkeypatch.setattr(config, "ENVIRONMENT", "production")
    phone = _phone()
    _create_user(phone)
    try:
        async def scenario(client):
            ratelimit.reset_rate_limits()
            response = await client.post("/api/auth/otp/request",
                                         json={"phone": phone, "purpose": "verify_phone"})
            assert response.status_code == 200, response.text
            payload = response.json()
            assert "dev_otp" not in payload
            assert payload["environment"] == "production"
            return True

        assert _run(_with_app(scenario)) is True
    finally:
        _delete_user(phone)


# ----------------------------------------------------------------------
# 2. change-password
# ----------------------------------------------------------------------
def test_change_password_rejects_wrong_and_shared_passwords(monkeypatch):
    monkeypatch.setattr(config, "COOKIE_SECURE", False)
    phone = _phone()
    password = "pilot-test-password-1"
    _create_user(phone, password)
    try:
        async def scenario(client):
            ratelimit.reset_rate_limits()
            signed = await client.post("/api/auth/login",
                                       json={"phone": phone, "password": password})
            assert signed.status_code == 200, signed.text

            wrong = await client.post("/api/auth/change-password", json={
                "current_password": "not-my-password", "new_password": "another-secret-99"})
            assert wrong.status_code == 403, wrong.text

            for weak in ("short", "bloodride123", "sprint2-login"):
                refused = await client.post("/api/auth/change-password", json={
                    "current_password": password, "new_password": weak})
                assert refused.status_code == 422, f"{weak} must be refused: {refused.text}"

            same = await client.post("/api/auth/change-password", json={
                "current_password": password, "new_password": password})
            assert same.status_code == 422

            strong = "quiet-river-2026"
            changed = await client.post("/api/auth/change-password", json={
                "current_password": password, "new_password": strong})
            assert changed.status_code == 200, changed.text
            assert changed.json()["changed"] is True
            return strong

        strong = _run(_with_app(scenario))

        with conftest.connect() as c:
            row = c.execute(
                "SELECT must_change_password, password_changed_at FROM app_user WHERE phone = %s",
                (phone,)).fetchone()
            assert row["must_change_password"] is False
            assert row["password_changed_at"] is not None
            assert c.execute("SELECT count(*) AS n FROM app_user WHERE phone = %s "
                             "AND password_hash = crypt(%s, password_hash)",
                             (phone, strong)).fetchone()["n"] == 1
            assert c.execute("SELECT count(*) AS n FROM app_user WHERE phone = %s "
                             "AND password_hash = crypt(%s, password_hash)",
                             (phone, password)).fetchone()["n"] == 0

        async def relogin(client):
            ratelimit.reset_rate_limits()
            old = await client.post("/api/auth/login", json={"phone": phone, "password": password})
            assert old.status_code == 401
            new = await client.post("/api/auth/login", json={"phone": phone, "password": strong})
            assert new.status_code == 200
            me = await client.get("/api/auth/me")
            assert me.status_code == 200 and me.json()["phone"] == phone
            return True

        assert _run(_with_app(relogin)) is True
    finally:
        _delete_user(phone)


# ----------------------------------------------------------------------
# 3. device push tokens
# ----------------------------------------------------------------------
def test_device_push_token_register_list_deactivate(monkeypatch):
    monkeypatch.setattr(config, "COOKIE_SECURE", False)
    owner_phone, other_phone = _phone(), _phone()
    _create_user(owner_phone)
    _create_user(other_phone)
    token = f"fcm-{uuid.uuid4().hex}"
    try:
        async def scenario(client):
            ratelimit.reset_rate_limits()
            await client.post("/api/auth/login", json={"phone": owner_phone,
                                                       "password": "pilot-test-password-1"})
            created = await client.post("/api/devices/push-token", json={
                "token": token, "platform": "android", "app_flavor": "rider"})
            assert created.status_code == 201, created.text
            assert created.json()["registered"] is True
            assert created.json()["is_active"] is True

            # registering the same token again is an upsert, not a second row
            again = await client.post("/api/devices/push-token", json={
                "token": token, "platform": "android", "app_flavor": "donor"})
            assert again.status_code == 201
            listed = await client.get("/api/devices/push-token")
            assert listed.status_code == 200
            assert listed.json()["count"] == 1
            assert listed.json()["devices"][0]["app_flavor"] == "donor"
            assert "token" not in listed.json()["devices"][0]      # the value is not echoed back

            # a different account cannot deactivate someone else's device
            transport = httpx.ASGITransport(app=main.app)
            async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as stranger:
                await stranger.post("/api/auth/login", json={
                    "phone": other_phone, "password": "pilot-test-password-1"})
                denied = await stranger.delete("/api/devices/push-token", params={"token": token})
                assert denied.json()["deactivated"] is False

            removed = await client.delete("/api/devices/push-token", params={"token": token})
            assert removed.status_code == 200 and removed.json()["deactivated"] is True
            empty = await client.get("/api/devices/push-token")
            assert empty.json()["count"] == 0
            # idempotent: a second sign-out says nothing was active, and still succeeds
            assert (await client.delete("/api/devices/push-token",
                                        params={"token": token})).json()["deactivated"] is False
            return True

        assert _run(_with_app(scenario)) is True
        with conftest.connect() as c:
            rows = c.execute("SELECT count(*) AS n FROM device_push_token WHERE token = %s",
                             (token,)).fetchone()["n"]
            assert rows == 1        # deactivated, never deleted
    finally:
        _delete_user(owner_phone)
        _delete_user(other_phone)


# ----------------------------------------------------------------------
# 4. rate limiting
# ----------------------------------------------------------------------
def _standalone_app() -> FastAPI:
    """The real middleware on a trivial app: the limiter is under test, not a database."""
    app = FastAPI()

    async def endpoint():
        return {"ok": True}

    app.post("/api/auth/login")(endpoint)
    app.post("/api/auth/otp/request")(endpoint)
    app.post("/api/requests")(endpoint)
    app.post("/api/rider/trips/{mission_id}/pickup")(endpoint)
    app.post("/api/staff/missions/{mission_id}/arrival")(endpoint)
    app.middleware("http")(ratelimit.middleware)
    return app


def test_rate_limit_login_otp_request_and_pin_bursts():
    ratelimit.reset_rate_limits()
    client = TestClient(_standalone_app())

    def burst(path, times, payload, headers=None):
        return [client.post(path, json=payload, headers=headers or {}).status_code
                for _ in range(times)]

    # login: 15 per minute per IP+phone
    statuses = burst("/api/auth/login", config.RATE_LIMIT_LOGIN + 1,
                     {"phone": "01711111111", "password": "x"})
    assert statuses[:-1] == [200] * config.RATE_LIMIT_LOGIN
    assert statuses[-1] == 429
    blocked = client.post("/api/auth/login", json={"phone": "01711111111", "password": "x"})
    assert blocked.status_code == 429
    assert blocked.headers["Retry-After"].isdigit()
    assert blocked.json()["detail"]["error"] == "rate_limited"
    # a different phone is a different bucket
    assert client.post("/api/auth/login",
                       json={"phone": "01711111112", "password": "x"}).status_code == 200

    # OTP request: 5 per 5 minutes per phone
    ratelimit.reset_rate_limits()
    statuses = burst("/api/auth/otp/request", config.RATE_LIMIT_OTP_PHONE + 1,
                     {"phone": "01711111113", "purpose": "verify_phone"})
    assert statuses[:-1] == [200] * config.RATE_LIMIT_OTP_PHONE
    assert statuses[-1] == 429

    # a public request: 10 per 10 minutes per IP
    ratelimit.reset_rate_limits()
    statuses = burst("/api/requests", config.RATE_LIMIT_REQUESTS + 1, {"x": 1})
    assert statuses[:-1] == [200] * config.RATE_LIMIT_REQUESTS
    assert statuses[-1] == 429

    # PIN entry: 20 per minute per IP (the database lockout is the second gate)
    ratelimit.reset_rate_limits()
    statuses = burst("/api/rider/trips/7/pickup", config.RATE_LIMIT_CODE_ENTRY + 1, {"code": "0000"})
    assert statuses[:-1] == [200] * config.RATE_LIMIT_CODE_ENTRY
    assert statuses[-1] == 429

    # X-Forwarded-For is ignored unless the deployment says a proxy is in front
    ratelimit.reset_rate_limits()
    burst("/api/requests", config.RATE_LIMIT_REQUESTS, {"x": 1})
    spoofed = client.post("/api/requests", json={"x": 1},
                          headers={"X-Forwarded-For": "203.0.113.9"})
    assert spoofed.status_code == 429, "a forged X-Forwarded-For must not open a new bucket"
    ratelimit.reset_rate_limits()


def test_rate_limit_on_the_real_app_and_normal_requests_survive():
    """The app the pilot runs has the limiter too; and one normal request is never a 429."""
    ratelimit.reset_rate_limits()
    client = TestClient(main.app)
    assert client.post("/api/requests").status_code == 422          # validation, not a limit
    for _ in range(config.RATE_LIMIT_REQUESTS):
        client.post("/api/requests")
    assert client.post("/api/requests").status_code == 429
    assert client.get("/api/auth/me").status_code == 401            # reads are not limited
    ratelimit.reset_rate_limits()


def test_health_reports_providers_and_keeps_the_old_keys():
    async def scenario(client):
        ratelimit.reset_rate_limits()
        response = await client.get("/api/health")
        assert response.status_code == 200, response.text
        body = response.json()
        for key in ("ok", "postgis", "donors", "ocr", "telegram",
                    "sms_provider", "push_provider", "environment"):
            assert key in body, f"/api/health lost {key}"
        assert body["ok"] is True
        assert body["sms_provider"] in ("sandbox", "ssl_wireless", "bulksmsbd")
        assert body["push_provider"] in ("sandbox", "fcm")
        return True

    assert _run(_with_app(scenario)) is True


# ----------------------------------------------------------------------
# 5. slip upload: real bytes in, 400 for a fake, 413 for too big
# ----------------------------------------------------------------------
def _multipart(filename="slip.png", content=PNG):
    # needed_by must be inside the next 30 days, in the family's local (Dhaka) reading of a datetime
    needed_by = (datetime.now() + timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M")
    return {
        "hospital_id": "1",
        "full_name": "Upload Check",
        "phone": _phone(),
        "blood_group": "O+",
        "bags_needed": "1",
        "urgency": "urgent",
        "needed_by": needed_by,
    }, {"slip": (filename, content, "image/png")}


def test_slip_upload_accepts_images_and_refuses_fakes():
    from app.routes.requests import _valid_image_magic

    assert _valid_image_magic(PNG)
    assert _valid_image_magic(b"\xff\xd8\xff\xe0" + b"0" * 32)                  # JPEG
    assert _valid_image_magic(b"RIFF" + b"\x00\x00\x00\x00" + b"WEBP" + b"0" * 8)
    assert not _valid_image_magic(b"MZ\x90\x00" + b"0" * 64)                    # a renamed .exe
    assert not _valid_image_magic(b"%PDF-1.7\n" + b"0" * 64)

    created = {}

    async def scenario(client):
        ratelimit.reset_rate_limits()
        # a real PNG goes through: past the magic-byte check to the database
        data, files = _multipart(content=PNG + uuid.uuid4().bytes)
        ok = await client.post("/api/requests", data=data, files=files)
        assert ok.status_code == 201, ok.text
        created["request_id"] = ok.json()["request_id"]

        # non-image bytes are refused before the hash, the disk or the database
        data, files = _multipart(content=b"MZ\x90\x00" + b"0" * 512)
        fake = await client.post("/api/requests", data=data, files=files)
        assert fake.status_code == 400, fake.text
        assert fake.json()["detail"]["error"] == "bad_slip"

        # an oversized photo is 413, not a validation error about a field
        data, files = _multipart(content=b"\xff\xd8\xff" + b"0" * (config.MAX_SLIP_BYTES + 1024))
        too_big = await client.post("/api/requests", data=data, files=files)
        assert too_big.status_code == 413, too_big.text
        assert too_big.json()["detail"]["error"] == "slip_too_large"
        return True

    assert _run(_with_app(scenario)) is True

    with conftest.connect() as c:
        row = c.execute("SELECT slip_id, hospital_id FROM blood_request WHERE request_id = %s",
                        (created["request_id"],)).fetchone()
        assert row["hospital_id"] == 1
        c.execute("DELETE FROM blood_request WHERE request_id = %s", (created["request_id"],))
        c.execute("DELETE FROM requisition_slip WHERE slip_id = %s", (row["slip_id"],))
        c.execute("DELETE FROM app_user WHERE account_type = 'guest' "
                  "AND full_name = 'Upload Check'")


# ----------------------------------------------------------------------
# 6. security headers
# ----------------------------------------------------------------------
def test_security_headers_on_api_responses():
    client = TestClient(main.app)
    response = client.get("/api/auth/me")             # signed out: 401, still a real response
    assert response.status_code == 401
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["X-Frame-Options"] == "DENY"
    assert response.headers["Referrer-Policy"] == "strict-origin-when-cross-origin"
    assert "geolocation=(self)" in response.headers["Permissions-Policy"]
    assert "microphone=()" in response.headers["Permissions-Policy"]


# ----------------------------------------------------------------------
# 7. production boot guard
# ----------------------------------------------------------------------
def test_production_boot_guard_refuses_weak_configuration():
    good_secret = "f" * 48
    assert config.production_config_problems({"ENVIRONMENT": "development",
                                              "SESSION_SECRET": "short"}) == []
    problems = config.production_config_problems({"ENVIRONMENT": "production"})
    assert any("SESSION_SECRET is missing" in p for p in problems)
    problems = config.production_config_problems({"ENVIRONMENT": "production",
                                                  "SESSION_SECRET": "short"})
    assert any("shorter than 32" in p for p in problems)
    problems = config.production_config_problems({"ENVIRONMENT": "production",
                                                  "SESSION_SECRET": "change-this-too-"
                                                                    "and-make-it-long-enough"})
    assert any("known default" in p for p in problems)
    problems = config.production_config_problems({"ENVIRONMENT": "production",
                                                  "SESSION_SECRET": good_secret,
                                                  "SMS_DEBUG_RETURN_OTP": "true"})
    assert any("SMS_DEBUG_RETURN_OTP" in p for p in problems)
    assert config.production_config_problems({
        "ENVIRONMENT": "production",
        "SESSION_SECRET": good_secret,
        "LINK_SECRET": good_secret,
        "SMS_DEBUG_RETURN_OTP": "false",
        "SMS_PROVIDER": "ssl_wireless",
        "SSLWIRELESS_API_TOKEN": "tok-123456",
        "SSLWIRELESS_SID": "BLOODRIDE",
        "PUSH_PROVIDER": "fcm",
        "FCM_PROJECT_ID": "bloodride-prod",
        "FCM_SERVICE_ACCOUNT_JSON": "/run/secrets/fcm.json",
        "OSRM_URL": "http://osrm:5000",
    }) == []


# ----------------------------------------------------------------------
# 8. the minimal pilot database: exactly 1 hospital, 1 donor, 1 rider
# ----------------------------------------------------------------------
def test_pilot_seed_is_exactly_one_hospital_one_donor_one_rider():
    seed_script = ROOT / "scripts" / "seed_pilot.sh"
    env = dict(os.environ)
    env.update({
        "PILOT_DB": PILOT_DB,
        "DATABASE_URL": conftest.DB,          # same server as the tests, so db_env.sh resolves it
        "PILOT_PASSWORD": "pilot-test-password",
    })
    env.pop("TEST_BASE_URL", None)
    try:
        seeded = subprocess.run(["bash", str(seed_script)], env=env, capture_output=True,
                                text=True, timeout=300)
        assert seeded.returncode == 0, seeded.stdout[-3000:] + seeded.stderr[-3000:]

        checked = subprocess.run(["bash", str(seed_script), "--check"], env=env,
                                 capture_output=True, text=True, timeout=300)
        assert checked.returncode == 0, checked.stdout[-3000:] + checked.stderr[-3000:]

        url = conftest.DB.rsplit("/", 1)[0] + "/" + PILOT_DB
        with psycopg.connect(url, autocommit=True, row_factory=dict_row) as c:
            counts = c.execute("""SELECT
                (SELECT count(*) FROM hospital) AS hospitals,
                (SELECT count(*) FROM donor) AS donors,
                (SELECT count(*) FROM rider) AS riders,
                (SELECT count(*) FROM hospital_staff) AS staff,
                (SELECT count(*) FROM app_user WHERE account_type = 'admin') AS ops,
                (SELECT count(*) FROM blood_request) AS requests""").fetchone()
            assert counts == {"hospitals": 1, "donors": 1, "riders": 1,
                              "staff": 1, "ops": 1, "requests": 0}
            hospital = c.execute(
                "SELECT hospital_id, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng "
                "FROM hospital WHERE name = 'United Medical College Hospital'").fetchone()
            assert hospital is not None
            assert abs(hospital["lat"] - 23.7979) < 1e-4 and abs(hospital["lng"] - 90.4470) < 1e-4

            # one real request: exactly one donor alerted, and the one rider takes the trip.
            # The whole flow runs in a transaction that is rolled back, so the database stays clean.
            with psycopg.connect(url, autocommit=False, row_factory=dict_row) as flow:
                donor = flow.execute("SELECT max(user_id) AS donor_id FROM donor").fetchone()["donor_id"]
                rider = flow.execute("SELECT user_id FROM rider LIMIT 1").fetchone()["user_id"]
                staff = flow.execute("SELECT user_id FROM hospital_staff LIMIT 1").fetchone()["user_id"]
                circle = flow.execute("SELECT community_id FROM community LIMIT 1").fetchone()["community_id"]
                created = flow.execute(
                    "CALL submit_request(%s, 'Pilot Check', '01899999999', 'O+', 1, 'urgent',"
                    " now() + interval '2 hours', 'pilot.png', %s, %s, 'FAMILY-UMCH')",
                    (hospital["hospital_id"], "pilot-" + uuid.uuid4().hex, circle)).fetchone()
                request_id = created["p_request_id"]
                slip_id = flow.execute("SELECT slip_id FROM blood_request WHERE request_id = %s",
                                       (request_id,)).fetchone()["slip_id"]
                flow.execute("CALL review_slip(%s, %s, true)", (slip_id, staff))
                flow.execute("CALL send_alert_wave(%s, 5, 10)", (request_id,))
                alerts = flow.execute("SELECT donor_id FROM donor_alert WHERE request_id = %s",
                                      (request_id,)).fetchall()
                assert [a["donor_id"] for a in alerts] == [donor], "exactly the one pilot donor"
                accepted = flow.execute(
                    "CALL accept_request(%s, %s)", (request_id, donor)).fetchone()
                assert accepted["p_result"] == "accepted"
                mission_id = accepted["p_mission_id"]
                flow.execute("CALL set_mission_ride_preference(%s, %s, true)",
                             (mission_id, donor))
                flow.execute("CALL accept_mission(%s, %s)", (mission_id, rider))
                assigned = flow.execute("SELECT rider_id FROM mission WHERE mission_id = %s",
                                        (mission_id,)).fetchone()["rider_id"]
                assert assigned == rider, "the one pilot rider takes the trip"
                flow.rollback()

            after = c.execute("SELECT count(*) AS n FROM blood_request").fetchone()["n"]
            assert after == 0, "the flow check must not leave a request in the pilot database"
    finally:
        with psycopg.connect(conftest.DB, autocommit=True) as admin:
            admin.execute(f'DROP DATABASE IF EXISTS "{PILOT_DB}" WITH (FORCE)')
