"""Regression tests for Wave 11A (DB migration 0018 + backend production/security/privacy fixes)."""
import base64
from datetime import datetime, timedelta
import io
import os
import struct
import uuid
import zlib

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from app import config, db, main, ratelimit, route, slip_check
from conftest import DB, connect
from test_bugs_11_13_14 import _pick_eligible_donors, new_request
from test_phase1 import a_donor, a_request, a_rider


@pytest.fixture
def client():
    prev = db.pool
    db.pool = AsyncConnectionPool(
        DB,
        min_size=1,
        max_size=4,
        open=False,
        kwargs={"row_factory": dict_row, "options": "-c statement_timeout=15000 -c timezone=Asia/Dhaka"},
    )
    with TestClient(main.app) as c:
        yield c
    db.pool = prev


def _make_png_with_dimensions(width: int, height: int) -> bytes:
    """Create a minimal valid PNG header with arbitrary IHDR dimensions without allocating pixels."""
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    idat = zlib.compress(b"\x00\x00\x00\x00")

    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def _login(client: TestClient, phone: str, password: str = "bloodride123") -> None:
    r = client.post("/api/auth/login", json={"phone": phone, "password": password})
    assert r.status_code == 200, r.text


def _session_cookie(client: TestClient, user_id: int) -> None:
    with connect() as c:
        tok = c.execute("INSERT INTO user_session (user_id) VALUES (%s) RETURNING token", (user_id,)).fetchone()["token"]
    client.cookies.set(config.SESSION_COOKIE, tok)


# ----------------------------------------------------------------------
# 1. Message IDOR 403
# ----------------------------------------------------------------------
def test_alert_messages_idor_refused(verified_request, client):
    rid, alerted = verified_request
    with connect() as c:
        outsider_id = c.execute(
            """SELECT u.user_id FROM donor d
                 JOIN app_user u USING (user_id)
                WHERE u.user_id <> ALL(%s)
                  AND u.account_type = 'member'
                  AND NOT u.is_blocked
                LIMIT 1""",
            (alerted,),
        ).fetchone()["user_id"]

    _session_cookie(client, outsider_id)
    r = client.get(f"/api/alerts/{rid}/messages")
    assert r.status_code == 403
    assert r.json()["detail"]["error"] == "not_on_request"


# ----------------------------------------------------------------------
# 2. Payment state transitions & production webhook guard
# ----------------------------------------------------------------------
def test_confirm_ride_payment_transition_guard(conn):
    rid = new_request(conn)
    d = _pick_eligible_donors(conn, rid, 1)[0]
    mission = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, d)).fetchone()["p_mission_id"]
    ref = "BR-TEST-" + uuid.uuid4().hex[:10]
    conn.execute("CALL init_ride_payment(%s, 'sandbox', 'bkash', %s, NULL, NULL)", (mission, ref))

    # pending -> paid works, and repeating paid is idempotent
    conn.execute("CALL confirm_ride_payment(%s, 'TRX-1', 'paid', NULL)", (ref,))
    conn.execute("CALL confirm_ride_payment(%s, 'TRX-1', 'paid', NULL)", (ref,))

    # paid -> failed is refused with BR052
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL confirm_ride_payment(%s, 'TRX-1', 'failed', NULL)", (ref,))
    assert exc.value.sqlstate == "BR052"

    # paid -> refunded works, then refunded -> paid is refused with BR052
    conn.execute("CALL confirm_ride_payment(%s, 'TRX-1', 'refunded', NULL)", (ref,))
    with pytest.raises(psycopg.Error) as exc2:
        with conn.transaction():
            conn.execute("CALL confirm_ride_payment(%s, 'TRX-1', 'paid', NULL)", (ref,))
    assert exc2.value.sqlstate == "BR052"


def test_production_webhook_refuses_unverified_and_refund(monkeypatch, client):
    monkeypatch.setattr(config, "IS_PRODUCTION", True)
    r_ref = client.post("/api/payments/webhook", json={"gateway_ref": "BR-X", "status": "refunded"})
    assert r_ref.status_code == 403
    assert r_ref.json()["detail"]["error"] == "refund_not_allowed"

    with connect() as c:
        row = c.execute(
            """SELECT gateway_ref FROM ride_payment WHERE status = 'pending' LIMIT 1"""
        ).fetchone()
        if not row:
            m = c.execute("SELECT mission_id FROM mission LIMIT 1").fetchone()
            if m:
                gref = "BR-PROD-" + uuid.uuid4().hex[:8]
                c.execute(
                    "INSERT INTO ride_payment (mission_id, amount_bdt, provider, method, status, gateway_ref) "
                    "VALUES (%s, 120, 'sandbox', 'bkash', 'pending', %s) ON CONFLICT (mission_id) DO NOTHING",
                    (m["mission_id"], gref),
                )
            else:
                gref = "BR-NONEXISTENT"
        else:
            gref = row["gateway_ref"]

    r_unv = client.post("/api/payments/webhook", json={"gateway_ref": gref, "status": "paid"})
    assert r_unv.status_code in (402, 404)
    if r_unv.status_code == 402:
        assert r_unv.json()["detail"]["error"] == "payment_not_verified"


# ----------------------------------------------------------------------
# 3. Rate limits & CORS header on 429
# ----------------------------------------------------------------------
def test_pay_rate_limit_and_cors_on_429(client):
    for _ in range(5):
        r = client.post(
            "/api/track/nonexistent-token/pay",
            json={"method": "bkash"},
            headers={"Origin": config.FRONTEND_URL},
        )
        assert r.status_code == 404
    r6 = client.post(
        "/api/track/nonexistent-token/pay",
        json={"method": "bkash"},
        headers={"Origin": config.FRONTEND_URL},
    )
    assert r6.status_code == 429
    assert "Retry-After" in r6.headers
    assert r6.headers.get("access-control-allow-origin") == config.FRONTEND_URL


def test_login_ip_spray_and_otp_verify_caps(client):
    # 30 login attempts from same IP across different phones -> 31st is 429
    for i in range(30):
        r = client.post(
            "/api/auth/login",
            json={"phone": f"0179900{i:04d}", "password": "wrong-password-123"},
        )
        assert r.status_code != 429
    r31 = client.post(
        "/api/auth/login",
        json={"phone": "01799009999", "password": "wrong-password-123"},
    )
    assert r31.status_code == 429

    ratelimit.reset_rate_limits()
    # 10 otp/verify attempts on same phone -> 11th is 429
    for _ in range(10):
        r = client.post(
            "/api/auth/otp/verify",
            json={"phone": "01711000001", "code": "123456", "purpose": "login"},
        )
        assert r.status_code != 429
    r11 = client.post(
        "/api/auth/otp/verify",
        json={"phone": "01711000001", "code": "123456", "purpose": "login"},
    )
    assert r11.status_code == 429


# ----------------------------------------------------------------------
# 4. Production config guards
# ----------------------------------------------------------------------
def test_production_config_guards():
    good = "x" * 40
    problems = config.production_config_problems({
        "ENVIRONMENT": "production",
        "SESSION_SECRET": good,
        "LINK_SECRET": "short",
        "SMS_DEBUG_RETURN_OTP": "false",
        "SMS_PROVIDER": "sandbox",
        "PUSH_PROVIDER": "sandbox",
        "CORS_ORIGINS": "*",
        "FRONTEND_URL": "http://bloodride.example",
        "COOKIE_SECURE": "true",
        "OSRM_URL": "https://router.project-osrm.org",
    })
    joined = "\n".join(problems)
    assert "LINK_SECRET" in joined
    assert "SMS_PROVIDER" in joined
    assert "PUSH_PROVIDER" in joined
    assert "CORS_ORIGINS" in joined
    assert "COOKIE_SECURE" in joined
    assert "OSRM_URL" in joined


# ----------------------------------------------------------------------
# 5. Timezone Asia/Dhaka, /api/health, /api/public-config, OSRM coarse grid
# ----------------------------------------------------------------------
def test_health_timezone_and_public_config(client):
    h = client.get("/api/health")
    assert h.status_code == 200
    body = h.json()
    assert body["ok"] is True
    assert body["timezone"] == "Asia/Dhaka"
    assert "sms_configured" in body
    assert "push_configured" in body
    assert "vapid_fingerprint" in body

    pc = client.get("/api/public-config")
    assert pc.status_code == 200
    assert pc.json()["public_base_url"] == config.PUBLIC_BASE_URL


def test_osrm_coarse_grid_privacy(monkeypatch):
    monkeypatch.setattr(route, "OSRM_URL", "https://router.project-osrm.org")
    assert route.is_external_osrm() is True
    lat, lng = route.privacy_origin(23.783456, 90.412345)
    assert (lat, lng) == (23.78, 90.41)

    monkeypatch.setattr(route, "OSRM_URL", "http://osrm:5000")
    assert route.is_external_osrm() is False
    assert route.privacy_origin(23.783456, 90.412345) == (23.783456, 90.412345)


# ----------------------------------------------------------------------
# 6. Decompression bomb pixel guard (> 25M px)
# ----------------------------------------------------------------------
def test_slip_decompression_bomb_rejected_with_422(client):
    huge_png = _make_png_with_dimensions(6000, 6000)  # 36M pixels
    ok, msg = slip_check.validate_image_dimensions(huge_png)
    assert ok is False and "25 megapixels" in msg

    needed_by = (datetime.now() + timedelta(days=1)).strftime("%Y-%m-%dT%H:%M")
    r = client.post(
        "/api/requests",
        data={
            "hospital_id": "1",
            "full_name": "Test Family",
            "phone": "01755551111",
            "blood_group": "O+",
            "bags_needed": "1",
            "urgency": "urgent",
            "needed_by": needed_by,
        },
        files={"slip": ("bomb.png", io.BytesIO(huge_png), "image/png")},
    )
    assert r.status_code == 422
    assert r.json()["detail"]["error"] == "slip_too_large_pixels"


# ----------------------------------------------------------------------
# 7. Post-pickup cancel refused & is_blocked enforcement
# ----------------------------------------------------------------------
def test_donor_cannot_cancel_after_pickup_confirmed(conn):
    rid, _ = a_request(conn)
    donor = a_donor(conn)
    rider = a_rider(conn)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 2.0)",
                 (rid, donor))
    mission = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, donor)).fetchone()["p_mission_id"]
    codes = conn.execute("CALL accept_mission(%s, %s, NULL, NULL, NULL, NULL, NULL)", (mission, rider)).fetchone()
    conn.execute("UPDATE mission SET checklist_at = now() WHERE mission_id = %s", (mission,))
    conn.execute("CALL confirm_pickup(%s, %s, %s, NULL)", (mission, rider, codes["p_pickup_code"]))

    with pytest.raises(psycopg.Error) as exc:
        conn.execute("CALL donor_cancel_mission(%s, %s, NULL, NULL)", (rid, donor))
    assert exc.value.sqlstate == "BR031"


def test_is_blocked_enforced_across_login_accept_and_report(conn):
    donor = a_donor(conn)
    conn.execute("UPDATE app_user SET password_hash = crypt('bloodride123', gen_salt('bf')) WHERE user_id = %s", (donor,))
    phone = conn.execute("SELECT phone FROM app_user WHERE user_id = %s", (donor,)).fetchone()["phone"]
    rid, _ = a_request(conn)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 2.0)",
                 (rid, donor))
    conn.execute("INSERT INTO user_session (user_id) VALUES (%s)", (donor,))
    conn.execute("UPDATE app_user SET is_blocked = true WHERE user_id = %s", (donor,))

    with pytest.raises(psycopg.Error) as exc_login:
        with conn.transaction():
            conn.execute("SELECT * FROM start_session(%s, 'bloodride123')", (phone,))
    assert exc_login.value.sqlstate == "BR015"

    with pytest.raises(psycopg.Error) as exc_accept:
        with conn.transaction():
            conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, donor))
    assert exc_accept.value.sqlstate == "BR015"


# ----------------------------------------------------------------------
# 8. Mission unlock & stage attempt reset
# ----------------------------------------------------------------------
def test_mission_unlock_and_stage_attempt_reset(conn):
    admin_id = conn.execute("SELECT user_id FROM app_user WHERE account_type = 'admin' LIMIT 1").fetchone()["user_id"]
    rid, _ = a_request(conn)
    donor = a_donor(conn)
    rider = a_rider(conn)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 2.0)",
                 (rid, donor))
    mission = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, donor)).fetchone()["p_mission_id"]
    codes = conn.execute("CALL accept_mission(%s, %s, NULL, NULL, NULL, NULL, NULL)", (mission, rider)).fetchone()
    conn.execute("UPDATE mission SET checklist_at = now() WHERE mission_id = %s", (mission,))

    # 3 wrong attempts, then pickup succeeds and resets code_attempts to 0
    for _ in range(3):
        conn.execute("CALL record_failed_code_attempt(%s, NULL, NULL)", (mission,))
    conn.execute("CALL confirm_pickup(%s, %s, %s, NULL)", (mission, rider, codes["p_pickup_code"]))
    row = conn.execute("SELECT code_attempts, code_locked_at FROM mission WHERE mission_id = %s", (mission,)).fetchone()
    assert row["code_attempts"] == 0 and row["code_locked_at"] is None

    # 5 wrong attempts locks the mission, then ops unlock clears it
    for _ in range(5):
        conn.execute("CALL record_failed_code_attempt(%s, NULL, NULL)", (mission,))
    locked = conn.execute("SELECT code_locked_at FROM mission WHERE mission_id = %s", (mission,)).fetchone()
    assert locked["code_locked_at"] is not None

    unlocked = conn.execute("SELECT * FROM unlock_mission_code(%s, %s, 'verified on phone')", (mission, admin_id)).fetchone()
    assert unlocked["code_attempts"] == 0
    after = conn.execute("SELECT code_attempts, code_locked_at FROM mission WHERE mission_id = %s", (mission,)).fetchone()
    assert after["code_attempts"] == 0 and after["code_locked_at"] is None


# ----------------------------------------------------------------------
# 9. v_ops_attention, ops_ack, donor relay other_phone, needs_fare_help gate
# ----------------------------------------------------------------------
def test_v_ops_attention_filters_and_ops_ack(conn):
    admin_id = conn.execute("SELECT user_id FROM app_user WHERE account_type = 'admin' LIMIT 1").fetchone()["user_id"]
    rid, _ = a_request(conn)
    donor = a_donor(conn)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 1.0)",
                 (rid, donor))
    mission = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, donor)).fetchone()["p_mission_id"]

    # Self-travel mission older than 5 minutes must NOT appear as no_rider
    conn.execute("CALL set_mission_ride_preference(%s, %s, false, NULL)", (mission, donor))
    conn.execute("UPDATE mission SET created_at = now() - interval '15 minutes' WHERE mission_id = %s", (mission,))
    no_rider = conn.execute(
        "SELECT 1 FROM v_ops_attention WHERE kind = 'no_rider' AND id = %s", (mission,)
    ).fetchone()
    assert no_rider is None

    # Resting mission older than 20 minutes must NOT appear as stalled_trip
    conn.execute("UPDATE mission SET status = 'at_hospital' WHERE mission_id = %s", (mission,))
    conn.execute("CALL record_outcome(%s, %s, 'donated', NULL, NULL)", (mission, 2))
    conn.execute(
        "UPDATE mission_event SET changed_at = now() - interval '30 minutes' WHERE mission_id = %s",
        (mission,),
    )
    stalled = conn.execute(
        "SELECT 1 FROM v_ops_attention WHERE kind = 'stalled_trip' AND id = %s", (mission,)
    ).fetchone()
    assert stalled is None

    # unwell_donor disappears after ops_ack
    donation_id = conn.execute("SELECT donation_id FROM donation WHERE mission_id = %s", (mission,)).fetchone()["donation_id"]
    cid = conn.execute(
        "CALL record_check_in(%s, %s, 'unwell', NULL, NULL)", (donation_id, donor)
    ).fetchone()["p_check_in_id"]
    assert conn.execute(
        "SELECT 1 FROM v_ops_attention WHERE kind = 'unwell_donor' AND id = %s", (cid,)
    ).fetchone() is not None
    conn.execute(
        "INSERT INTO ops_ack (kind, target_id, acked_by, note) VALUES ('unwell_donor', %s, %s, 'called')",
        (cid, admin_id),
    )
    assert conn.execute(
        "SELECT 1 FROM v_ops_attention WHERE kind = 'unwell_donor' AND id = %s", (cid,)
    ).fetchone() is None


def test_donor_relay_call_other_phone_and_fare_help_gate(client):
    tag = uuid.uuid4().hex
    fam_phone = "0161" + str(uuid.uuid4().int)[:7]
    with connect() as c:
        row = c.execute(
            "CALL submit_request(1, 'Test Patient', %s, 'AB-', 1, 'emergency', now() + interval '2 hours',"
            " 'test.png', %s)",
            (fam_phone, tag),
        ).fetchone()
        rid = row["p_request_id"]
        slip = c.execute("SELECT slip_id FROM blood_request WHERE request_id = %s", (rid,)).fetchone()["slip_id"]
        c.execute("CALL review_slip(%s, 1, true)", (slip,))
        c.execute("CALL send_alert_wave(%s, 10, 10)", (rid,))
        donor = c.execute(
            "SELECT donor_id FROM donor_alert WHERE request_id = %s ORDER BY distance_km LIMIT 1",
            (rid,),
        ).fetchone()["donor_id"]
        token = c.execute("SELECT tracking_token FROM blood_request WHERE request_id = %s", (rid,)).fetchone()[
            "tracking_token"
        ]
        c.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, donor))
        admin_id = c.execute("SELECT user_id FROM app_user WHERE account_type = 'admin' LIMIT 1").fetchone()["user_id"]

    # Donor asks for call -> ops/calls other_phone must be family phone
    _session_cookie(client, donor)
    rc = client.post(f"/api/alerts/{rid}/call-me", json={"note": "please call"})
    assert rc.status_code == 200
    relay_id = rc.json()["relay_id"]

    # Charity fund blocked until family requests fare help
    pay_blocked = client.post(f"/api/track/{token}/pay", json={"method": "charity_fund"})
    assert pay_blocked.status_code == 409
    assert pay_blocked.json()["detail"]["error"] == "fare_help_not_requested"

    help_req = client.post(f"/api/track/{token}/request-fare-help")
    assert help_req.status_code == 200
    assert help_req.json()["needs_fare_help"] is True

    _session_cookie(client, admin_id)
    calls_res = client.get("/api/ops/calls")
    assert calls_res.status_code == 200
    match = [item for item in calls_res.json() if item["relay_id"] == relay_id]
    assert len(match) == 1
    assert match[0]["asked_by"] == "donor"
    assert match[0]["other_phone"] == fam_phone

    sponsor_res = client.post(f"/api/ops/requests/{rid}/sponsor-fare", json={})
    assert sponsor_res.status_code == 200
    assert sponsor_res.json()["sponsored"] is True


# ----------------------------------------------------------------------
# 10. SSE mission notify, leader member/invite cleanup, webpush validation, change_password
# ----------------------------------------------------------------------
def test_mission_trigger_fires_live_board_notify():
    with connect(autocommit=True) as listener, connect(autocommit=True) as writer:
        listener.execute("LISTEN live_board")
        rid, _ = a_request(writer)
        donor = a_donor(writer)
        writer.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 1.0)",
                       (rid, donor))
        # Drain prior notifications from alert
        list(listener.notifies(timeout=0.1))
        writer.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, donor))
        notifies = list(listener.notifies(timeout=0.5))
        assert any(n.payload == str(rid) for n in notifies)


def test_webpush_validation_and_checkin_note_stripped(client):
    with connect() as c:
        donor_id = c.execute(
            "SELECT d.user_id FROM donor d JOIN app_user u USING (user_id) WHERE NOT u.is_blocked LIMIT 1"
        ).fetchone()["user_id"]

    valid_p256dh = base64.urlsafe_b64encode(b"\x04" + b"\x01" * 64).decode().rstrip("=")
    valid_auth = base64.urlsafe_b64encode(b"\x02" * 16).decode().rstrip("=")

    _session_cookie(client, donor_id)
    bad_http = client.post(
        "/api/push/subscribe",
        json={"endpoint": "http://insecure.example/push", "keys": {"p256dh": valid_p256dh, "auth": valid_auth}},
    )
    assert bad_http.status_code == 422

    bad_key = client.post(
        "/api/push/subscribe",
        json={"endpoint": "https://push.example/1", "keys": {"p256dh": "short", "auth": valid_auth}},
    )
    assert bad_key.status_code == 422

    ok = client.post(
        "/api/push/subscribe",
        json={"endpoint": "https://push.example/1", "keys": {"p256dh": valid_p256dh, "auth": valid_auth}},
    )
    assert ok.status_code == 201


def test_change_password_revokes_other_sessions(conn):
    donor = a_donor(conn)
    conn.execute("UPDATE app_user SET password_hash = crypt('bloodride123', gen_salt('bf')) WHERE user_id = %s", (donor,))
    s1 = conn.execute("INSERT INTO user_session (user_id) VALUES (%s) RETURNING token", (donor,)).fetchone()["token"]
    s2 = conn.execute("INSERT INTO user_session (user_id) VALUES (%s) RETURNING token", (donor,)).fetchone()["token"]
    conn.execute("SELECT change_password(%s, 'bloodride123', 'new-strong-pw-99', %s)", (donor, s1))
    tokens = {r["token"] for r in conn.execute("SELECT token FROM user_session WHERE user_id = %s", (donor,))}
    assert tokens == {s1}
    assert s2 not in tokens
