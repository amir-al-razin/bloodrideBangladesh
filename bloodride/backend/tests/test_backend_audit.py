"""Regression tests for the backend/database audit findings."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta

import httpx
import pytest
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

import conftest
from app import config, main, push, ratelimit


PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d494844520000000100000001080200000090"
    "7753de0000000c4944415408d763f8cfc000000301010018dd8db10000"
    "000049454e44ae426082")


async def _with_app(fn):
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


def _run(coro):
    import asyncio
    return asyncio.run(coro)


def _cleanup_request(c, request_id: int, phone: str):
    c.execute("DELETE FROM blood_request WHERE request_id = %s", (request_id,))
    c.execute("DELETE FROM app_user WHERE phone = %s AND account_type = 'guest'", (phone,))


def test_auto_verified_slip_notifies_staff_only_and_no_donor(monkeypatch):
    """Owner decision: no donor contact of any kind before hospital staff approve."""
    from app.routes import requests as request_routes
    from app import slip_check

    tag = uuid.uuid4().hex
    family_phone = "0164" + str(uuid.uuid4().int)[:7]
    token_value = f"audit-staff-{tag}"
    today = None
    hospital = None
    doctor = None
    with conftest.connect() as c:
        row = c.execute("SELECT hospital_id, name FROM hospital ORDER BY hospital_id LIMIT 1").fetchone()
        hospital = row
        doctor = c.execute(
            "SELECT bmdc_reg_no FROM known_doctor WHERE hospital_id = %s AND verified "
            "AND bmdc_reg_no ~ '^[A-Z]-?[0-9]{3,6}$' ORDER BY bmdc_reg_no LIMIT 1",
            (row["hospital_id"],)).fetchone()
        staff = c.execute(
            "SELECT user_id FROM hospital_staff WHERE hospital_id = %s LIMIT 1",
            (row["hospital_id"],)).fetchone()
        today = conftest.db_today(c)
        c.execute(
            "INSERT INTO device_push_token (user_id, platform, token, app_flavor, is_active) "
            "VALUES (%s, 'android', %s, 'staff', true) ON CONFLICT (token) DO NOTHING",
            (staff["user_id"], token_value))

    ocr_text = (f"{hospital['name']}\nBlood group: O+\nDate: {today:%d/%m/%Y}\n"
                f"BMDC Reg No: {doctor['bmdc_reg_no']}")
    monkeypatch.setattr(slip_check, "read_slip", lambda path: ocr_text)
    monkeypatch.setattr(slip_check, "compute_dhash", lambda path: uuid.uuid4().hex[:16])
    created = {}

    async def scenario(client):
        ratelimit.reset_rate_limits()
        push.reset_sandbox_outbox()
        needed_by = (datetime.now() + timedelta(hours=3)).strftime("%Y-%m-%dT%H:%M")
        data = {
            "hospital_id": str(hospital["hospital_id"]),
            "full_name": "Audit Family",
            "phone": family_phone,
            "blood_group": "O+",
            "bags_needed": "1",
            "urgency": "urgent",
            "needed_by": needed_by,
        }
        files = {"slip": ("slip.png", PNG + uuid.uuid4().bytes, "image/png")}
        response = await client.post("/api/requests", data=data, files=files)
        assert response.status_code == 201, response.text
        created["request_id"] = response.json()["request_id"]
        await push.drain()
        return response.json()

    body = _run(_with_app(scenario))
    try:
        assert body["slip_status"] == "auto_verified", body
        outbox = push.sandbox_outbox(50)
        assert any(e.get("data", {}).get("type") == "staff_new_request" for e in outbox), outbox
        assert not [e for e in outbox if e.get("data", {}).get("type") in ("standby_ping", "donor_alert")], outbox
        with conftest.connect() as c:
            assert c.execute("SELECT count(*) AS n FROM donor_alert WHERE request_id = %s",
                             (created["request_id"],)).fetchone()["n"] == 0
    finally:
        with conftest.connect() as c:
            slip_id = c.execute("SELECT slip_id FROM blood_request WHERE request_id = %s",
                                (created["request_id"],)).fetchone()
            _cleanup_request(c, created["request_id"], family_phone)
            if slip_id:
                c.execute("DELETE FROM requisition_slip WHERE slip_id = %s", (slip_id["slip_id"],))
            c.execute("DELETE FROM device_push_token WHERE token = %s", (token_value,))


# ---------------------------------------------------------------- 0022: flow safety
import psycopg


def test_invalid_quiet_hours_is_refused_in_sql_and_search_does_not_crash(conn):
    assert conn.execute("SELECT in_quiet_hours('25:00-07:00') AS q").fetchone()["q"] is False
    assert conn.execute("SELECT in_quiet_hours('22:00-07:00', '23:30'::time) AS q").fetchone()["q"] is True
    donor = conn.execute(
        "INSERT INTO app_user (full_name, phone, password_hash, account_type) "
        "VALUES ('Quiet Test', '01699990001', crypt('x', gen_salt('bf')), 'member') RETURNING user_id"
    ).fetchone()["user_id"]
    conn.execute("INSERT INTO donor (user_id, blood_group, home_location) "
                 "VALUES (%s, 'AB-', ST_MakePoint(90.39, 23.73)::geography)", (donor,))
    with pytest.raises(psycopg.Error):
        with conn.transaction():
            conn.execute("UPDATE donor SET quiet_hours = '25:00-07:00' WHERE user_id = %s", (donor,))


def test_invalid_quiet_hours_is_rejected_by_settings_route(monkeypatch):
    phone, tag = "0164" + str(uuid.uuid4().int)[:7], uuid.uuid4().hex
    with conftest.connect() as c:
        uid = c.execute(
            "INSERT INTO app_user (full_name, phone, password_hash, account_type) "
            "VALUES ('Quiet API', %s, crypt('x', gen_salt('bf')), 'member') RETURNING user_id",
            (phone,)).fetchone()["user_id"]
        c.execute("INSERT INTO donor (user_id, blood_group, home_location) "
                  "VALUES (%s, 'AB-', ST_MakePoint(90.39, 23.73)::geography)", (uid,))
        token = c.execute("INSERT INTO user_session (user_id) VALUES (%s) RETURNING token",
                          (uid,)).fetchone()["token"]

    async def scenario(client):
        ratelimit.reset_rate_limits()
        client.cookies.set(config.SESSION_COOKIE, token)
        bad = await client.post("/api/me/settings", json={"quiet_hours": "25:00-07:00"})
        assert bad.status_code == 422, bad.text
        assert bad.json()["detail"]["error"] == "bad_quiet_hours"
        good = await client.post("/api/me/settings", json={"quiet_hours": "22:00-07:00"})
        assert good.status_code == 200, good.text
        assert good.json()["quiet_hours"] == "22:00-07:00"
        return True

    assert _run(_with_app(scenario)) is True
    with conftest.connect() as c:
        c.execute("DELETE FROM app_user WHERE phone = %s", (phone,))


def test_promoted_backup_gets_an_arrival_code(conn):
    from test_phase1 import a_donor, a_request

    rid, _ = a_request(conn)
    d1 = a_donor(conn, group="AB-", metres_from_hospital=1200)
    d2 = a_donor(conn, group="AB-", metres_from_hospital=1800)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) "
                 "VALUES (%s, %s, 1, 1.2), (%s, %s, 1, 1.8)", (rid, d1, rid, d2))
    conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, d1))
    conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, d2))
    out = conn.execute("CALL donor_cancel_mission(%s, %s, NULL, NULL)", (rid, d1)).fetchone()
    assert out["p_promoted_donor_id"] == d2
    promoted = conn.execute(
        "SELECT status, arrival_code FROM mission WHERE mission_id = %s",
        (out["p_promoted_mission_id"],)).fetchone()
    assert promoted["status"] == "reserved"
    assert promoted["arrival_code"] is not None and len(promoted["arrival_code"].strip()) == 4
    # the promoted donor can actually check in at the counter with the code on their page
    from test_counter import staff_of
    conn.execute("CALL arrival_at_counter(%s, %s, %s, NULL)",
                 (out["p_promoted_mission_id"], staff_of(conn), promoted["arrival_code"]))


def test_dropoff_straight_from_resting_still_records_return_leg_and_payout(conn):
    from test_counter import at_the_counter, staff_of

    mission, rider, codes, rid, _ = at_the_counter(conn)
    conn.execute("CALL record_outcome(%s, %s, 'donated', NULL, NULL)", (mission, staff_of(conn)))
    conn.execute("UPDATE mission SET donated_at = now() - interval '25 minutes' WHERE mission_id = %s", (mission,))
    out = conn.execute("CALL confirm_dropoff(%s, %s, %s, NULL)",
                       (mission, rider, codes["p_dropoff_code"])).fetchone()
    assert out["p_status"] == "completed"
    legs = conn.execute("SELECT leg_no FROM trip WHERE mission_id = %s ORDER BY leg_no", (mission,)).fetchall()
    assert [r["leg_no"] for r in legs] == [1, 2]
    pay = conn.execute("SELECT leg_no FROM payout_entry WHERE mission_id = %s ORDER BY leg_no", (mission,)).fetchall()
    assert [r["leg_no"] for r in pay] == [1, 2]
    events = [r["to_status"] for r in conn.execute(
        "SELECT to_status FROM mission_event WHERE mission_id = %s ORDER BY seq", (mission,))]
    assert "returning" in events and events[-1] == "completed"


def test_arrival_before_pickup_is_refused(conn):
    from test_phase1 import a_donor, a_request, a_rider
    from test_counter import staff_of

    rid, _ = a_request(conn)
    donor = a_donor(conn, metres_from_hospital=1500)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) "
                 "VALUES (%s, %s, 1, 1.5)", (rid, donor))
    mission = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, donor)).fetchone()["p_mission_id"]
    rider = a_rider(conn)
    codes = conn.execute("CALL accept_mission(%s, %s)", (mission, rider)).fetchone()
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL arrival_at_counter(%s, %s, %s, NULL)",
                         (mission, staff_of(conn), codes["p_arrival_code"]))
    assert exc.value.sqlstate == "BR031"
    assert conn.execute("SELECT count(*) AS n FROM payout_entry WHERE mission_id = %s",
                        (mission,)).fetchone()["n"] == 0


def test_gps_bypass_is_recorded_visible_to_ops_and_ackable(conn):
    from test_counter import a_mission_ready, staff_of

    mission, rider, codes, rid, donor = a_mission_ready(conn)
    row = conn.execute("SELECT pickup_gps_bypass_at, dropoff_gps_bypass_at FROM mission WHERE mission_id = %s",
                       (mission,)).fetchone()
    assert row["pickup_gps_bypass_at"] is not None and row["dropoff_gps_bypass_at"] is None
    attn = conn.execute("SELECT 1 FROM v_ops_attention WHERE kind = 'gps_bypass' AND id = %s",
                        (mission,)).fetchone()
    assert attn is not None
    admin = conn.execute("SELECT user_id FROM app_user WHERE account_type = 'admin' LIMIT 1").fetchone()["user_id"]
    conn.execute("INSERT INTO ops_ack (kind, target_id, acked_by, note) "
                 "VALUES ('gps_bypass', %s, %s, 'checked')", (mission, admin))
    assert conn.execute("SELECT 1 FROM v_ops_attention WHERE kind = 'gps_bypass' AND id = %s",
                        (mission,)).fetchone() is None
    conn.execute("CALL arrival_at_counter(%s, %s, %s, NULL)", (mission, staff_of(conn), codes["p_arrival_code"]))
    conn.execute("CALL record_outcome(%s, %s, 'donated', NULL, NULL)", (mission, staff_of(conn)))
    conn.execute("UPDATE mission SET donated_at = now() - interval '25 minutes' WHERE mission_id = %s", (mission,))
    conn.execute("CALL unlock_return(%s, NULL, NULL, NULL)", (mission,))
    conn.execute("CALL confirm_dropoff(%s, %s, %s, NULL)", (mission, rider, codes["p_dropoff_code"]))
    row = conn.execute("SELECT dropoff_gps_bypass_at FROM mission WHERE mission_id = %s", (mission,)).fetchone()
    assert row["dropoff_gps_bypass_at"] is not None


def test_ops_ack_hides_stalled_trip(conn):
    from test_counter import a_mission_ready

    mission, _, _, _, _ = a_mission_ready(conn)
    conn.execute("UPDATE mission SET created_at = now() - interval '40 minutes' WHERE mission_id = %s",
                 (mission,))
    conn.execute("UPDATE mission_event SET changed_at = now() - interval '40 minutes' WHERE mission_id = %s",
                 (mission,))
    assert conn.execute("SELECT 1 FROM v_ops_attention WHERE kind = 'stalled_trip' AND id = %s",
                        (mission,)).fetchone() is not None
    admin = conn.execute("SELECT user_id FROM app_user WHERE account_type = 'admin' LIMIT 1").fetchone()["user_id"]
    conn.execute("INSERT INTO ops_ack (kind, target_id, acked_by, note) "
                 "VALUES ('stalled_trip', %s, %s, 'called rider')", (mission, admin))
    assert conn.execute("SELECT 1 FROM v_ops_attention WHERE kind = 'stalled_trip' AND id = %s",
                        (mission,)).fetchone() is None


def test_donor_search_index_formulation_keeps_the_same_matches(conn):
    from test_db_rules import new_request

    rid = new_request(conn, group="AB-")
    hospital = conn.execute(
        "SELECT ST_Y(h.location::geometry) AS lat, ST_X(h.location::geometry) AS lng "
        "FROM blood_request r JOIN hospital h USING (hospital_id) WHERE r.request_id = %s",
        (rid,)).fetchone()
    tag = uuid.uuid4().hex[:6]
    plain = "0163" + str(uuid.uuid4().int)[:7]
    fresh = "0163" + str(uuid.uuid4().int)[:7]
    ids = []
    with conn.transaction():
        for phone, name in ((plain, "Plain"), (fresh, "Fresh")):
            uid = conn.execute(
                "INSERT INTO app_user (full_name, phone, password_hash, account_type) "
                "VALUES (%s, %s, crypt('x', gen_salt('bf')), 'member') RETURNING user_id",
                (name + tag, phone)).fetchone()["user_id"]
            conn.execute(
                "INSERT INTO donor (user_id, blood_group, home_location, max_km) "
                "SELECT %s, 'AB-', ST_Project(h.location::geography, 2000, radians(45))::geography, 10 "
                "FROM hospital h WHERE h.hospital_id = 1", (uid,))
            conn.execute("INSERT INTO health_verdict (donor_id, verdict, valid_until) "
                         "VALUES (%s, 'can_donate', dhaka_today() + 90)", (uid,))
            ids.append(uid)
        # fresh donor's home is far away, but the 6-hour current_location is 1 km from hospital
        conn.execute(
            "UPDATE donor SET home_location = ST_SetSRID(ST_MakePoint(90.80, 24.10), 4326)::geography, "
            "current_location = ST_Project(h.location::geography, 1000, 0)::geography, "
            "current_location_at = now() "
            "FROM hospital h WHERE h.hospital_id = 1 AND donor.user_id = %s", (ids[1],))
    found = {r["donor_id"] for r in conn.execute("SELECT donor_id FROM donors_in_ring(%s, 5)", (rid,))}
    assert ids[0] in found and ids[1] in found
    # let the fresh location expire -> it falls back to the far home and leaves the ring
    conn.execute("UPDATE donor SET current_location_at = now() - interval '7 hours' WHERE user_id = %s",
                 (ids[1],))
    found = {r["donor_id"] for r in conn.execute("SELECT donor_id FROM donors_in_ring(%s, 5)", (rid,))}
    assert ids[0] in found and ids[1] not in found
    # the exact per-donor max_km is still applied: a 1 km cap excludes a 2 km donor
    conn.execute("UPDATE donor SET max_km = 1 WHERE user_id = %s", (ids[0],))
    found = {r["donor_id"] for r in conn.execute("SELECT donor_id FROM donors_in_ring(%s, 5)", (rid,))}
    assert ids[0] not in found


def test_chat_closes_when_the_donation_is_recorded(conn):
    from test_counter import at_the_counter, staff_of

    mission, _, _, rid, donor = at_the_counter(conn)
    requester = conn.execute("SELECT requester_id FROM blood_request WHERE request_id = %s",
                             (rid,)).fetchone()["requester_id"]
    conn.execute("CALL record_outcome(%s, %s, 'donated', NULL, NULL)", (mission, staff_of(conn)))
    assert conn.execute("SELECT status FROM blood_request WHERE request_id = %s",
                        (rid,)).fetchone()["status"] == "filled"     # screens read this as "found"
    for who in (donor, requester):
        with pytest.raises(psycopg.Error) as exc:
            with conn.transaction():
                conn.execute("CALL send_message(%s, %s, 'hello after donation')", (rid, who))
        assert exc.value.sqlstate == "BR006"


def test_chat_stays_open_when_no_donation_happened(conn):
    from test_counter import at_the_counter, staff_of

    mission, _, _, rid, _ = at_the_counter(conn)
    conn.execute("CALL record_outcome(%s, %s, 'not_today', NULL, NULL)", (mission, staff_of(conn)))
    assert conn.execute("SELECT status FROM blood_request WHERE request_id = %s",
                        (rid,)).fetchone()["status"] != "closed"


def test_crossmatch_mismatch_uses_not_today_and_does_not_bar_the_donor(conn):
    from test_counter import at_the_counter, staff_of

    mission, _, _, rid, donor = at_the_counter(conn)
    conn.execute("CALL record_outcome(%s, %s, 'not_today', NULL, NULL)", (mission, staff_of(conn)))
    assert conn.execute("SELECT is_available FROM donor WHERE user_id = %s",
                        (donor,)).fetchone()["is_available"] is True
    assert conn.execute("SELECT verdict FROM health_verdict WHERE donor_id = %s",
                        (donor,)).fetchone()["verdict"] == "can_donate"
    m = conn.execute("SELECT status, return_eligible FROM mission WHERE mission_id = %s",
                     (mission,)).fetchone()
    assert m["status"] == "cancelled" and m["return_eligible"] is True
    assert conn.execute("SELECT status FROM blood_request WHERE request_id = %s",
                        (rid,)).fetchone()["status"] != "closed"


def test_family_tracking_reports_actual_widen_minutes():
    from test_phase1 import a_request
    from app import config as app_config

    assert app_config.ESCALATION_WIDEN_MINUTES == 8
    tag = uuid.uuid4().hex
    phone = "0164" + str(uuid.uuid4().int)[:7]
    with conftest.connect() as c:
        row = c.execute(
            "CALL submit_request(1, 'Widen Check', %s, 'AB-', 1, 'urgent', "
            "now() + interval '4 hours', 'widen.png', %s)", (phone, tag)).fetchone()
        token = row["p_token"]
        request_id = row["p_request_id"]

    async def scenario(client):
        ratelimit.reset_rate_limits()
        response = await client.get(f"/api/track/{token}")
        assert response.status_code == 200, response.text
        return response.json()

    try:
        body = _run(_with_app(scenario))
        assert body["wave_minutes"] == 8
    finally:
        with conftest.connect() as c:
            slip = c.execute("SELECT slip_id FROM blood_request WHERE request_id = %s",
                             (request_id,)).fetchone()
            c.execute("DELETE FROM blood_request WHERE request_id = %s", (request_id,))
            if slip:
                c.execute("DELETE FROM requisition_slip WHERE slip_id = %s", (slip["slip_id"],))
            c.execute("DELETE FROM app_user WHERE phone = %s AND account_type = 'guest'", (phone,))


def test_family_cannot_pay_twice_through_gateway_and_charity_fund(conn):
    from test_phase1 import a_donor, a_request

    admin = conn.execute("SELECT user_id FROM app_user WHERE account_type = 'admin' LIMIT 1").fetchone()["user_id"]
    fund = conn.execute("SELECT fund_id FROM charity_fund ORDER BY fund_id LIMIT 1").fetchone()["fund_id"]

    rid1, _ = a_request(conn)
    d1 = a_donor(conn, group="AB-", metres_from_hospital=1500)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 1.5)",
                 (rid1, d1))
    m1 = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid1, d1)).fetchone()["p_mission_id"]
    conn.execute("UPDATE blood_request SET needs_fare_help = true WHERE request_id = %s", (rid1,))
    conn.execute("CALL init_ride_payment(%s, 'sandbox', 'bkash', %s, NULL, NULL)", (m1, "BR-A-" + uuid.uuid4().hex[:8]))
    ref = conn.execute("SELECT gateway_ref FROM ride_payment WHERE mission_id = %s", (m1,)).fetchone()["gateway_ref"]
    conn.execute("CALL confirm_ride_payment(%s, 'TRX-PAID', 'paid', NULL)", (ref,))
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL sponsor_mission_fare(%s, %s, %s, NULL, NULL)", (m1, fund, admin))
    assert exc.value.sqlstate == "BR044"

    rid2, _ = a_request(conn)
    d2 = a_donor(conn, group="AB-", metres_from_hospital=1700)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 1.7)",
                 (rid2, d2))
    m2 = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid2, d2)).fetchone()["p_mission_id"]
    conn.execute("UPDATE blood_request SET needs_fare_help = true WHERE request_id = %s", (rid2,))
    conn.execute("CALL sponsor_mission_fare(%s, %s, %s, NULL, NULL)", (m2, fund, admin))
    with pytest.raises(psycopg.Error) as exc2:
        with conn.transaction():
            conn.execute("CALL init_ride_payment(%s, 'sandbox', 'card', %s, NULL, NULL)",
                         (m2, "BR-B-" + uuid.uuid4().hex[:8]))
    assert exc2.value.sqlstate == "BR042"


def test_seeded_predictable_invite_codes_are_replaced(conn):
    circle = conn.execute(
        "SELECT community_id, name FROM community WHERE name = 'Demo City (DGH Demo & Demo University)'"
    ).fetchone()
    predictable = {
        "JOIN-" + __import__("hashlib").md5(circle["name"].encode()).hexdigest()[:4].upper(),
        "FAMILY-" + __import__("hashlib").md5(circle["name"].encode()).hexdigest()[:4].upper(),
    }
    codes = {r["code"] for r in conn.execute(
        "SELECT code FROM community_invite WHERE community_id = %s", (circle["community_id"],))}
    assert not (codes & predictable), codes
    test_c = conn.execute(
        "INSERT INTO community (name, kind, join_policy) VALUES (%s, 'club', 'invite') RETURNING community_id",
        ("Predictable Invite Test " + uuid.uuid4().hex[:6],)).fetchone()["community_id"]
    got = conn.execute(
        "INSERT INTO community_invite (code, community_id, kind) VALUES ('JOIN-ABCD', %s, 'member') "
        "RETURNING code", (test_c,)).fetchone()["code"]
    assert got != "JOIN-ABCD" and got.startswith("JOIN-")


def test_bkash_checkout_is_refused_in_production(monkeypatch):
    from app import payments

    monkeypatch.setenv("PAYMENT_PROVIDER", "bkash")
    monkeypatch.setattr(config, "IS_PRODUCTION", True)
    monkeypatch.setattr(payments, "active_provider", lambda: "bkash")
    with pytest.raises(RuntimeError) as exc:
        payments.start_checkout(1, 100, "bkash", "BR-1", "http://localhost/cb")
    assert "not implemented" in str(exc.value)
    verdict = _run(payments.verify_callback({"paymentID": "PAY-1", "status": "paid"},
                                            expected_ref="BR-1", expected_amount=100))
    assert verdict["verified"] is False and verdict["reason"] == "bkash_checkout_not_implemented"
    problems = config.production_config_problems({
        "ENVIRONMENT": "production", "SESSION_SECRET": "z" * 48, "LINK_SECRET": "y" * 32,
        "SMS_PROVIDER": "bulksmsbd", "BULKSMSBD_API_KEY": "k",
        "PUSH_PROVIDER": "fcm", "FCM_PROJECT_ID": "p", "FCM_SERVICE_ACCOUNT_JSON": "/run/secrets/x",
        "OSRM_URL": "http://osrm:5000", "COOKIE_SECURE": "true", "FRONTEND_URL": "https://x",
        "PAYMENT_PROVIDER": "bkash",
    })
    assert any("bkash" in p.lower() and "not implemented" in p.lower() for p in problems), problems


def test_push_send_to_user_survives_one_failing_device(monkeypatch):
    from app import push as push_mod

    async def devices(user_id, flavors=None):
        return [{"token": "bad", "platform": "android"},
                {"token": "good", "platform": "android"}]

    async def fake_fcm(token, title, body, data=None):
        if token == "bad":
            raise RuntimeError("provider blew up")
        return True

    monkeypatch.setattr(push_mod, "tokens_for_user", devices)
    monkeypatch.setattr(push_mod, "provider", lambda: "fcm")
    monkeypatch.setattr(push_mod, "_fcm_send", fake_fcm)
    result = _run(push_mod.send_to_user(1, "t", "b", "/x"))
    assert result["sent"] == 1 and result["devices"] == 2


def test_signup_refuses_shared_demo_password():
    phone = "0164" + str(uuid.uuid4().int)[:7]

    async def scenario(client):
        ratelimit.reset_rate_limits()
        response = await client.post("/api/auth/signup", json={
            "full_name": "Weak Signup", "phone": phone, "password": "bloodride123",
            "blood_group": "O+", "lat": 23.73, "lng": 90.39})
        assert response.status_code == 422, response.text
        assert response.json()["detail"]["error"] == "weak_password"
        return True

    assert _run(_with_app(scenario)) is True
    with conftest.connect() as c:
        c.execute("DELETE FROM app_user WHERE phone = %s", (phone,))


def test_public_communities_carries_join_policy_for_the_donor_pages():
    async def scenario(client):
        ratelimit.reset_rate_limits()
        response = await client.get("/api/communities")
        assert response.status_code == 200, response.text
        rows = response.json()
        dhanmondi = next(r for r in rows if r["name"] == "Dhanmondi")
        assert dhanmondi["join_policy"] == "open"
        assert "email_domain" in dhanmondi
        return True

    assert _run(_with_app(scenario)) is True


# ---------------------------------------------------------------- 0029: review fixes
def _donated_self_travel(conn):
    from test_counter import at_the_counter, staff_of

    mission, _, _, _, donor = at_the_counter(conn)
    conn.execute("UPDATE mission SET rider_id = NULL, travel_mode = 'self', pickup_code = NULL, "
                 "dropoff_code = NULL WHERE mission_id = %s", (mission,))
    conn.execute("CALL record_outcome(%s, %s, 'donated', NULL, NULL)", (mission, staff_of(conn)))
    return mission, donor


def _status(conn, mission):
    return conn.execute("SELECT status FROM mission WHERE mission_id = %s", (mission,)).fetchone()["status"]


def _done(conn):
    return {r["mission_id"] for r in conn.execute("SELECT mission_id FROM complete_self_travel_missions()")}


def test_self_travel_completes_only_after_the_rest(conn):
    mission, _ = _donated_self_travel(conn)
    assert mission not in _done(conn) and _status(conn, mission) == "resting"
    conn.execute("UPDATE mission SET donated_at = now() - interval '21 minutes' WHERE mission_id = %s",
                 (mission,))
    assert mission in _done(conn) and _status(conn, mission) == "completed"


def test_sweep_never_cancels_a_self_travel_donation(conn):
    mission, _ = _donated_self_travel(conn)
    conn.execute("UPDATE mission SET donated_at = now() - interval '7 hours' WHERE mission_id = %s", (mission,))
    conn.execute("SELECT * FROM sweep_stale_missions(NULL, 0)")
    assert _status(conn, mission) == "completed"


def test_escorted_resting_mission_is_not_auto_completed(conn):
    from test_counter import at_the_counter, staff_of

    mission, *_ = at_the_counter(conn)
    conn.execute("CALL record_outcome(%s, %s, 'donated', NULL, NULL)", (mission, staff_of(conn)))
    conn.execute("UPDATE mission SET donated_at = now() - interval '21 minutes' WHERE mission_id = %s",
                 (mission,))
    assert mission not in _done(conn) and _status(conn, mission) == "resting"


def test_dropoff_gps_bypass_stays_visible_after_completion(conn):
    mission, _ = _donated_self_travel(conn)
    conn.execute("UPDATE mission SET status = 'completed', dropoff_gps_bypass_at = now() "
                 "WHERE mission_id = %s", (mission,))
    assert conn.execute("SELECT 1 FROM v_ops_attention WHERE kind = 'gps_bypass' AND id = %s",
                        (mission,)).fetchone()


def test_an_old_ack_does_not_hide_a_new_stall(conn):
    from test_counter import at_the_counter

    mission, *_ = at_the_counter(conn)
    admin = conn.execute("SELECT user_id FROM app_user WHERE account_type = 'admin' LIMIT 1").fetchone()
    conn.execute("UPDATE mission SET created_at = now() - interval '5 hours' WHERE mission_id = %s", (mission,))
    conn.execute("UPDATE mission_event SET changed_at = now() - interval '2 hours' WHERE mission_id = %s",
                 (mission,))
    conn.execute("INSERT INTO ops_ack (kind, target_id, acked_by, acked_at) "
                 "VALUES ('stalled_trip', %s, %s, now() - interval '3 hours')", (mission, admin["user_id"]))
    assert conn.execute("SELECT 1 FROM v_ops_attention WHERE kind = 'stalled_trip' AND id = %s",
                        (mission,)).fetchone()
