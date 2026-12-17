"""Wave 9B: the 60-second escalation worker, SMS alert deep links, and VAPID browser web push.

Every test drives the real app over ASGI against the throwaway database. The requests, missions,
tokens and users created here are removed afterwards, because a leftover searching request would
make the next suite's stall count wrong.
"""
import asyncio
import base64
import uuid

import httpx
import psycopg
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

import conftest
from app import config, escalation, push, ratelimit
from app.routes import requests as request_routes

PASSWORD = "pilot-test-password-1"


def _run(coro):
    return asyncio.run(coro)


def _phone() -> str:
    return "017" + str(uuid.uuid4().int)[-8:]


def _create_user(phone: str) -> int:
    with conftest.connect() as c:
        row = c.execute(
            "INSERT INTO app_user (full_name, phone, password_hash, account_type) "
            "VALUES ('Webpush Test', %s, crypt(%s, gen_salt('bf')), 'member') RETURNING user_id",
            (phone, PASSWORD)).fetchone()
    return row["user_id"]


def _delete_user(phone: str) -> None:
    with conftest.connect() as c:
        c.execute("DELETE FROM app_user WHERE phone = %s", (phone,))


async def _with_app(fn):
    """Run an ASGI scenario with app.db.pool pointed at the throwaway test database."""
    pool = AsyncConnectionPool(conftest.DB, min_size=1, max_size=4, open=False,
                               kwargs={"row_factory": dict_row})
    from app import main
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


# ---------------------------------------------------------------- request fixtures
def _make_request(group: str = "B+", bags: int = 5, minutes_waited: int = 30) -> tuple[int, int, str, str]:
    """An approved request whose first distance round already went out.

    Returns (request_id, slip_id, tag, guest_phone). The last round is aged by `minutes_waited`,
    which is what makes the escalation worker consider it due. Cleanup is the caller's job.
    """
    tag = uuid.uuid4().hex
    phone = _phone()
    with conftest.connect() as c:
        row = c.execute(
            "CALL submit_request(1, 'Escalation Test', %s, %s, %s, 'emergency',"
            " now() + interval '3 hours', 'test.png', %s)",
            (phone, group, bags, tag)).fetchone()
        request_id = row["p_request_id"]
        slip_id = c.execute("SELECT slip_id FROM blood_request WHERE request_id = %s",
                            (request_id,)).fetchone()["slip_id"]
        c.execute("CALL review_slip(%s, 1, true)", (slip_id,))
        c.execute("CALL send_alert_wave(%s, 10, 10)", (request_id,))
        c.execute(
            """UPDATE blood_request
                  SET last_wave_at = now() - make_interval(mins => %s),
                      last_widened_at = NULL,
                      stall_notified_at = NULL
                WHERE request_id = %s""", (minutes_waited, request_id))
        c.execute("UPDATE requisition_slip SET reviewed_at = now() - make_interval(mins => %s)"
                  " WHERE slip_id = %s", (minutes_waited, slip_id))
    return request_id, slip_id, tag, phone


def _cleanup(request_id: int, slip_id: int, tag: str, phone: str) -> None:
    with conftest.connect() as c:
        c.execute("DELETE FROM donation WHERE mission_id IN"
                  " (SELECT mission_id FROM mission WHERE request_id = %s)", (request_id,))
        c.execute("DELETE FROM mission WHERE request_id = %s", (request_id,))
        c.execute("DELETE FROM blood_request WHERE request_id = %s", (request_id,))
        c.execute("DELETE FROM requisition_slip WHERE slip_id = %s", (slip_id,))
        c.execute("DELETE FROM requisition_slip WHERE image_hash = %s", (tag,))
        c.execute("DELETE FROM app_user WHERE phone = %s AND account_type = 'guest'", (phone,))


def _counts_for(request_id: int) -> dict:
    with conftest.connect() as c:
        row = c.execute(
            """SELECT (SELECT count(*) FROM donor_alert WHERE request_id = %s) AS alerts,
                      (SELECT count(*) FROM sms_outbox WHERE request_id = %s) AS sms
            """, (request_id, request_id)).fetchone()
    return row


# ---------------------------------------------------------------- 1. widen, alert, SMS, push
def test_escalation_widens_alerts_sms_and_push_once(monkeypatch):
    monkeypatch.setattr(config, "PUSH_PROVIDER", "sandbox")
    push.reset_sandbox_outbox()
    request_id, slip_id, tag, phone = _make_request("B+", bags=5, minutes_waited=30)
    tokens: list[str] = []
    try:
        with conftest.connect() as c:
            first_round = c.execute(
                "SELECT count(*) AS n FROM donor_alert WHERE request_id = %s AND round_no = 1",
                (request_id,)).fetchone()["n"]
            target = c.execute(
                "SELECT donor_id FROM donors_in_ring(%s, 10) LIMIT 1", (request_id,)).fetchone()
        assert first_round > 0, "the seed needs B+ donors inside 5 km for this test"
        assert target is not None, "the seed needs a B+ donor in the 5-10 km ring"
        newly_expected_donor = target["donor_id"]

        # A donor who will only be alerted by the wider round, with both an Android and a PWA token.
        fcm_token = f"fcm-{uuid.uuid4().hex}"
        endpoint = f"https://push.example.test/{uuid.uuid4().hex}"
        tokens += [fcm_token, endpoint]
        with conftest.connect() as c:
            c.execute(
                """INSERT INTO device_push_token (user_id, platform, token, app_flavor, is_active)
                   VALUES (%s, 'android', %s, 'donor', true)""",
                (newly_expected_donor, fcm_token))
            c.execute(
                """INSERT INTO device_push_token (user_id, platform, token, app_flavor, p256dh, auth)
                   VALUES (%s, 'webpush', %s, 'donor', 'test-p256dh', 'test-auth')""",
                (newly_expected_donor, endpoint))

        async def scenario():
            tick = await escalation.run_escalation_tick()
            await push.drain()
            return tick

        tick = _run(_with_app(lambda client: scenario()))
        assert set(tick) == {"widened", "newly_alerted", "expired", "overdue_approvals",
                             "stalled_notified", "abandoned_trips_released"}
        assert tick["widened"] == 1
        assert tick["newly_alerted"] > 0

        counts = _counts_for(request_id)
        assert counts["alerts"] == first_round + tick["newly_alerted"]
        assert counts["sms"] == tick["newly_alerted"]

        with conftest.connect() as c:
            sms = c.execute(
                "SELECT body, phone_masked FROM sms_outbox WHERE request_id = %s ORDER BY outbox_id",
                (request_id,)).fetchall()
            round_two = c.execute(
                "SELECT donor_id, round_no FROM donor_alert WHERE request_id = %s AND round_no = 2",
                (request_id,)).fetchall()
        assert sms, "every newly alerted donor gets one SMS"
        for row in sms:
            assert f"/alert/{request_id}" in row["body"]
            assert len(row["body"]) <= 160, "the SMS must stay in one segment"
            assert "***" in row["phone_masked"], "the outbox never stores a dialable number"
        assert all(r["round_no"] == 2 for r in round_two)

        outbox = push.sandbox_outbox(50)
        mine = [entry for entry in outbox
                if entry["user_id"] == newly_expected_donor
                and entry["url"].endswith(f"/alert/{request_id}")]
        platforms = {entry["platform"] for entry in mine}
        assert {"android", "webpush"} <= platforms, "the same alert must reach FCM and Web Push"

        # A second tick immediately is a no-op: no second widening, no duplicate SMS or push.
        before = _counts_for(request_id)
        push.reset_sandbox_outbox()
        again = _run(_with_app(lambda client: scenario()))
        assert again == {"widened": 0, "newly_alerted": 0, "expired": 0, "overdue_approvals": 0,
                         "stalled_notified": 0, "abandoned_trips_released": 0}
        assert _counts_for(request_id) == before
        assert not [e for e in push.sandbox_outbox(50) if e["url"].endswith(f"/alert/{request_id}")]
    finally:
        _cleanup(request_id, slip_id, tag, phone)
        with conftest.connect() as c:
            for token in tokens:
                c.execute("DELETE FROM device_push_token WHERE token = %s", (token,))
        push.reset_sandbox_outbox()


# ---------------------------------------------------------------- 2. stalled request, told once
def test_stalled_request_notified_once(monkeypatch):
    request_id, slip_id, tag, phone = _make_request("B+", bags=5, minutes_waited=25)
    try:
        async def scenario():
            first = await escalation.run_escalation_tick()
            second = await escalation.run_escalation_tick()
            return first, second

        first, second = _run(_with_app(lambda client: scenario()))
        assert first["stalled_notified"] >= 1
        assert second["stalled_notified"] == 0
        with conftest.connect() as c:
            row = c.execute("SELECT stall_notified_at FROM blood_request WHERE request_id = %s",
                            (request_id,)).fetchone()
        assert row["stall_notified_at"] is not None
    finally:
        _cleanup(request_id, slip_id, tag, phone)


# ---------------------------------------------------------------- 3. abandoned rider claim
def test_abandoned_rider_claim_is_released_and_reoffered(monkeypatch):
    monkeypatch.setattr(config, "PUSH_PROVIDER", "sandbox")
    request_id, slip_id, tag, phone = _make_request("O-", bags=2, minutes_waited=1)
    rider_id = None
    mission_id = None
    try:
        with conftest.connect() as c:
            donor = c.execute("SELECT donor_id FROM donor_alert WHERE request_id = %s"
                              " AND round_no = 1 LIMIT 1", (request_id,)).fetchone()
            assert donor is not None
            mission = c.execute("CALL accept_request(%s, %s)", (request_id, donor["donor_id"])).fetchone()
            mission_id = mission["p_mission_id"]
            rider = c.execute(
                """SELECT r.user_id FROM rider r
                    WHERE r.on_duty
                      AND NOT EXISTS (SELECT 1 FROM mission m WHERE m.rider_id = r.user_id
                                       AND m.status NOT IN ('completed', 'cancelled', 'failed_screening'))
                    ORDER BY r.user_id LIMIT 1""").fetchone()
            assert rider is not None
            rider_id = rider["user_id"]
            c.execute("CALL accept_mission(%s, %s)", (mission_id, rider_id))
            # the rider claimed 40 minutes ago and the phone has sent no fix for 30 minutes
            c.execute("UPDATE mission SET rider_claimed_at = now() - interval '40 minutes'"
                      " WHERE mission_id = %s", (mission_id,))
            c.execute("UPDATE rider SET location_at = now() - interval '30 minutes'"
                      " WHERE user_id = %s", (rider_id,))
            assert c.execute("SELECT count(*) AS n FROM trip WHERE mission_id = %s AND leg_no = 1",
                             (mission_id,)).fetchone()["n"] == 1

        async def scenario():
            return await escalation.run_escalation_tick()

        tick = _run(_with_app(lambda client: scenario()))
        assert tick["abandoned_trips_released"] >= 1
        with conftest.connect() as c:
            row = c.execute(
                """SELECT status, rider_id, pickup_at, rider_claimed_at, rider_released_at,
                          pickup_code, dropoff_code, arrival_code
                     FROM mission WHERE mission_id = %s""", (mission_id,)).fetchone()
            legs = c.execute("SELECT count(*) AS n FROM trip WHERE mission_id = %s AND leg_no = 1",
                             (mission_id,)).fetchone()["n"]
        assert row["status"] == "en_route"          # the forward-only trigger is respected
        assert row["rider_id"] is None              # back on the open board
        assert row["pickup_at"] is None
        assert row["rider_claimed_at"] is None
        assert row["rider_released_at"] is not None
        assert row["pickup_code"] is None and row["dropoff_code"] is None and row["arrival_code"] is None
        assert legs == 0, "the stale leg-1 trip must go, or accept_mission cannot insert a new one"
    finally:
        _cleanup(request_id, slip_id, tag, phone)


# ---------------------------------------------------------------- 4. VAPID key and subscription
def test_vapid_key_is_a_valid_uncompressed_p256_point():
    key = config.VAPID_PUBLIC_KEY or None
    from app import vapid
    key = vapid.public_key()
    assert key, "a key must exist even with no VAPID_* environment"
    assert key[0] == "B", "an uncompressed P-256 point starts with 0x04, which is 'B' in base64url"
    assert 86 <= len(key) <= 88, "65 bytes is 87 base64url characters"
    raw = base64.urlsafe_b64decode(key + "=" * ((4 - len(key) % 4) % 4))
    assert len(raw) == 65 and raw[0] == 4


def test_push_vapid_endpoint_and_webpush_registration(monkeypatch):
    monkeypatch.setattr(config, "COOKIE_SECURE", False)
    monkeypatch.setattr(config, "PUSH_PROVIDER", "sandbox")
    phone = _phone()
    _create_user(phone)
    endpoint = f"https://push.example.test/{uuid.uuid4().hex}"
    valid_p256dh = base64.urlsafe_b64encode(b"\x04" + b"\x01" * 64).decode().rstrip("=")
    valid_auth = base64.urlsafe_b64encode(b"\x02" * 16).decode().rstrip("=")
    try:
        async def scenario(client):
            ratelimit.reset_rate_limits()
            public = await client.get("/api/push/vapid-public-key")
            assert public.status_code == 200, public.text
            body = public.json()
            assert body["enabled"] is True
            assert body["provider"] == "sandbox"
            assert body["public_key"].startswith("B")

            await client.post("/api/auth/login", json={"phone": phone, "password": PASSWORD})
            created = await client.post("/api/push/subscribe", json={
                "endpoint": endpoint,
                "keys": {"p256dh": valid_p256dh, "auth": valid_auth},
            })
            assert created.status_code == 201, created.text
            assert created.json()["platform"] == "webpush"

            status = await client.get("/api/push/status")
            assert status.json()["browsers"] == 1

            # a webpush token without its two keys is refused by the device endpoint too
            missing = await client.post("/api/devices/push-token", json={
                "token": endpoint, "platform": "webpush"})
            assert missing.status_code == 422

            me = await client.get("/api/auth/me")
            push.reset_sandbox_outbox()
            delivered = await push.send_to_user(
                me.json()["user_id"], "BloodRide test", "browser alerts work", "/donor",
                flavors=("donor",))
            assert delivered["provider"] == "sandbox"
            recorded = push.sandbox_outbox(5)
            assert any(entry["platform"] == "webpush" and entry["url"] == "/donor"
                       for entry in recorded), "Web Push delivery must reach the PWA token"

            removed = await client.delete("/api/push/subscribe",
                                          params={"endpoint": endpoint})
            assert removed.json()["deactivated"] is True
            assert (await client.get("/api/push/status")).json()["browsers"] == 0
            return True

        assert _run(_with_app(scenario)) is True
        with conftest.connect() as c:
            row = c.execute(
                """SELECT platform, p256dh, auth, is_active FROM device_push_token
                    WHERE token = %s""", (endpoint,)).fetchone()
        assert row["platform"] == "webpush"
        assert row["p256dh"] == valid_p256dh and row["auth"] == valid_auth
        assert row["is_active"] is False
    finally:
        _delete_user(phone)
        with conftest.connect() as c:
            c.execute("DELETE FROM device_push_token WHERE token = %s", (endpoint,))
