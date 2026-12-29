"""Wave 7A: the developer-only sandbox at /api/dev, and the production lockout around it.

The suite walks the same road a human tester walks on one laptop: sign in as staff, as the donor, as
the rider, teleport the rider onto the pickup point so BR046 passes, wind the 20-minute rest back so
BR030 passes, and fetch the DGH Demo sample slip. Every fixture is created here and deleted afterwards,
so the sample data is never touched.

Run with `bash scripts/test.sh` (it builds a throwaway database first).
"""
import asyncio
import hashlib
import uuid

import httpx
import pytest
from fastapi import HTTPException
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

import conftest
from app import config, main
from app.routes import dev_sandbox


# ---------------------------------------------------------------- harness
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


def _run(coro):
    return asyncio.run(coro)


def _phone(prefix: str = "016") -> str:
    return prefix + str(uuid.uuid4().int)[-8:]


def _pickup_code(mission_id: int) -> str:
    with conftest.connect() as c:
        row = c.execute("SELECT btrim(pickup_code) AS code FROM mission WHERE mission_id = %s",
                        (mission_id,)).fetchone()
    return row["code"]


# ---------------------------------------------------------------- scenario data
class Scenario:
    """One hospital, one staff member, one donor and one rider, plus a request with a live mission."""

    def __init__(self):
        self.tag = uuid.uuid4().hex
        self.staff_phone = _phone("015")
        self.donor_phone = _phone("017")
        self.rider_phone = _phone("019")
        self.family_phone = _phone("018")
        self.hospital_id = self.staff_id = self.donor_id = self.rider_id = None
        self.request_id = self.mission_id = None

    def build(self):
        with conftest.connect() as c:
            self.hospital_id = c.execute(
                """INSERT INTO hospital (name, address, location)
                   VALUES (%s, 'test road, Dhaka', ST_MakePoint(90.4470, 23.7979)::geography)
                   RETURNING hospital_id""", (f"Sandbox Hospital {self.tag[:6]}",)).fetchone()["hospital_id"]
            self.staff_id = self._user(c, f"Sandbox Staff {self.tag[:4]}", self.staff_phone, "staff")
            c.execute("INSERT INTO hospital_staff (user_id, hospital_id) VALUES (%s, %s)",
                      (self.staff_id, self.hospital_id))
            self.donor_id = self._user(c, f"Sandbox Donor {self.tag[:4]}", self.donor_phone, "member")
            c.execute(
                """INSERT INTO donor (user_id, blood_group, home_location)
                   VALUES (%s, 'AB-', ST_Project(ST_MakePoint(90.4470, 23.7979)::geography,
                                                 300, radians(45))::geography)""", (self.donor_id,))
            c.execute("""INSERT INTO health_verdict (donor_id, verdict) VALUES (%s, 'can_donate')""",
                      (self.donor_id,))
            self.rider_id = self._user(c, f"Sandbox Rider {self.tag[:4]}", self.rider_phone, "member")
            c.execute(
                """INSERT INTO rider (user_id, rider_type, licence_no, plate_no, on_duty,
                                      last_location, location_at)
                   VALUES (%s, 'volunteer', %s, %s, true,
                           ST_Project(ST_MakePoint(90.4470, 23.7979)::geography, 2000, radians(0))::geography,
                           now())""",
                (self.rider_id, f"LIC-{self.tag[:8]}", f"DHK-{self.tag[:6]}"))

            row = c.execute(
                """CALL submit_request(%s, 'Sandbox Patient', %s, 'AB-', 1, 'emergency',
                                      now() + interval '2 hours', %s, %s)""",
                (self.hospital_id, self.family_phone, f"/tmp/{self.tag}.png", self.tag)).fetchone()
            self.request_id = row["p_request_id"]
            slip_id = c.execute("SELECT slip_id FROM blood_request WHERE request_id = %s",
                                (self.request_id,)).fetchone()["slip_id"]
            c.execute("CALL review_slip(%s::int, %s::int, true)", (slip_id, self.staff_id))
            c.execute("CALL send_alert_wave(%s::int, 10, 10)", (self.request_id,))
            accepted = c.execute("CALL accept_request(%s::int, %s::int, NULL, NULL)",
                                 (self.request_id, self.donor_id)).fetchone()
            assert accepted["p_result"] == "accepted", accepted
            self.mission_id = accepted["p_mission_id"]
            c.execute("CALL set_mission_ride_preference(%s::int, %s::int, true, NULL)",
                      (self.mission_id, self.donor_id))
            c.execute("CALL accept_mission(%s::int, %s::int, NULL, NULL, NULL, NULL, NULL)",
                      (self.mission_id, self.rider_id))
            c.execute("CALL rider_checklist(%s::int, %s::int, true, true, NULL)",
                      (self.mission_id, self.rider_id))
        return self

    @staticmethod
    def _user(c, name, phone, account_type):
        return c.execute(
            """INSERT INTO app_user (full_name, phone, password_hash, account_type)
               VALUES (%s, %s, crypt('sandbox-test-pass', gen_salt('bf')), %s)
               RETURNING user_id""", (name, phone, account_type)).fetchone()["user_id"]

    def drop(self):
        with conftest.connect() as c:
            # payout_entry is append-only on purpose (trg_payout_immutable), and trip.payout_entry has
            # no cascade. A test that created a payout has to take it away with triggers off on this
            # one cleanup connection, exactly as `db/build.sh` starts from an empty database.
            c.execute("SET session_replication_role = replica")
            if self.request_id:
                c.execute("DELETE FROM donation WHERE mission_id IN "
                          "(SELECT mission_id FROM mission WHERE request_id = %s)", (self.request_id,))
                # payout_entry holds (mission_id, leg_no) against trip with no cascade
                c.execute("DELETE FROM payout_entry WHERE mission_id IN "
                          "(SELECT mission_id FROM mission WHERE request_id = %s)", (self.request_id,))
                c.execute("DELETE FROM mission WHERE request_id = %s", (self.request_id,))
                c.execute("DELETE FROM blood_request WHERE request_id = %s", (self.request_id,))
                c.execute("DELETE FROM requisition_slip WHERE image_hash = %s", (self.tag,))
            for uid in (self.rider_id, self.donor_id, self.staff_id):
                if uid:
                    c.execute("DELETE FROM app_user WHERE user_id = %s", (uid,))
            c.execute("DELETE FROM app_user WHERE phone = %s AND account_type = 'guest'",
                      (self.family_phone,))
            if self.hospital_id:
                c.execute("DELETE FROM hospital WHERE hospital_id = %s", (self.hospital_id,))
            c.execute("SET session_replication_role = origin")


# ---------------------------------------------------------------- state
def test_state_lists_real_personas_and_the_active_mission(monkeypatch):
    scenario = Scenario().build()
    try:
        # two donors is enough to be a demo database; this proves the threshold is read, not hard-coded
        monkeypatch.setattr(dev_sandbox, "PILOT_DONOR_MAX", 10_000)

        async def scenario_body(client):
            res = await client.get("/api/dev/state")
            assert res.status_code == 200, res.text
            return res.json()

        body = _run(_with_app(scenario_body))
        assert body["user"] is None
        assert body["db_mode"] == "pilot"                   # the threshold was moved, not the data
        keys = {p["key"]: p for p in body["personas"]}
        assert {"guest", "staff", "donor", "rider", "ops", "leader"} <= set(keys)
        assert keys["guest"]["active"] is True
        assert keys["staff"]["user_id"] == scenario.staff_id
        assert keys["staff"]["target_path"] == "/staff"
        assert keys["donor"]["user_id"] == scenario.donor_id
        assert keys["donor"]["target_path"] == f"/alert/{scenario.request_id}"
        assert keys["rider"]["user_id"] == scenario.rider_id
        assert keys["rider"]["target_path"] == "/rider"
        assert keys["ops"]["target_path"] == "/ops"
        assert keys["leader"]["target_path"] == "/leader"

        mission = body["active_mission"]
        assert mission["request_id"] == scenario.request_id
        assert mission["status"] in ("searching", "filled", "open")
        assert mission["track_path"].startswith("/track/")
        assert mission["alerted_count"] >= 1
        trip = mission["trip"]
        assert trip["trip_id"] == scenario.mission_id
        assert trip["status"] == "en_route"
        assert trip["checklist_ok"] is True
        assert trip["pickup_code"] == _pickup_code(scenario.mission_id)
        assert trip["rest_remaining_seconds"] is None
    finally:
        scenario.drop()


def test_state_reports_the_demo_database_by_donor_count():
    scenario = Scenario().build()
    try:
        async def scenario_body(client):
            res = await client.get("/api/dev/state")
            assert res.status_code == 200, res.text
            return res.json()

        body = _run(_with_app(scenario_body))
        assert body["db_mode"] == "demo"                    # the seeded test database has thousands
        assert body["donor_count"] > 10
    finally:
        scenario.drop()


# ---------------------------------------------------------------- impersonation
def test_impersonate_each_role_and_sign_out(monkeypatch):
    monkeypatch.setattr(config, "COOKIE_SECURE", False)     # ASGI tests speak plain http
    scenario = Scenario().build()
    try:
        async def scenario_body(client):
            staff = await client.post("/api/dev/impersonate", json={"user_id": scenario.staff_id})
            assert staff.status_code == 200, staff.text
            assert staff.json()["role"] == "staff"
            assert staff.json()["redirect"] == "/staff"
            assert client.cookies.get(config.SESSION_COOKIE)

            me = await client.get("/api/auth/me")
            assert me.status_code == 200, me.text
            assert me.json()["user_id"] == scenario.staff_id
            queue = await client.get("/api/staff/queue")     # the cookie is a real staff session
            assert queue.status_code == 200, queue.text

            state = (await client.get("/api/dev/state")).json()
            assert state["user"]["role"] == "staff"
            assert {p["key"] for p in state["personas"] if p["active"]} == {"staff"}

            # the same browser, now the donor, landed on the alert page for this request
            donor = await client.post("/api/dev/impersonate", json={"user_id": scenario.donor_id})
            assert donor.status_code == 200, donor.text
            assert donor.json()["role"] == "donor"
            assert donor.json()["redirect"] == f"/alert/{scenario.request_id}"
            assert (await client.get(f"/api/alerts/{scenario.request_id}")).status_code == 200

            rider = await client.post("/api/dev/impersonate", json={"user_id": scenario.rider_id})
            assert rider.json()["role"] == "rider"
            assert rider.json()["redirect"] == "/rider"
            assert (await client.get("/api/rider/trips")).status_code == 200

            # a redirect outside this site is refused, not followed
            evil = await client.post("/api/dev/impersonate",
                                     json={"user_id": scenario.staff_id,
                                           "redirect_to": "//example.com/phish"})
            assert evil.json()["redirect"] == "/staff"

            out = await client.post("/api/dev/impersonate", json={"user_id": None})
            assert out.status_code == 200
            assert out.json()["redirect"] == "/request"
            assert (await client.get("/api/auth/me")).status_code == 401
            return True

        assert _run(_with_app(scenario_body)) is True
        with conftest.connect() as c:
            left = c.execute("SELECT count(*) AS n FROM user_session WHERE user_id IN "
                             "(%s, %s, %s)", (scenario.staff_id, scenario.donor_id,
                                              scenario.rider_id)).fetchone()["n"]
        assert left == 0, "signing out must leave no session row behind"
    finally:
        scenario.drop()


def test_impersonate_unknown_user_is_404():
    async def scenario_body(client):
        res = await client.post("/api/dev/impersonate", json={"user_id": 99_000_001})
        assert res.status_code == 404, res.text
        return res.json()

    body = _run(_with_app(scenario_body))
    assert body["detail"]["error"] == "no_such_user"


# ---------------------------------------------------------------- GPS geofence (BR046)
def test_teleport_puts_the_rider_inside_the_pickup_geofence(monkeypatch):
    monkeypatch.setattr(config, "COOKIE_SECURE", False)
    scenario = Scenario().build()
    try:
        # a rider two kilometres away is the honest default: BR046 refuses the pickup
        with conftest.connect() as c:
            c.execute("CALL set_rider_location(%s::int, 23.7770, 90.4470, NULL)",
                      (scenario.rider_id,))
        code = _pickup_code(scenario.mission_id)

        async def scenario_body(client):
            await client.post("/api/dev/impersonate", json={"user_id": scenario.rider_id})
            far = await client.post(f"/api/rider/trips/{scenario.mission_id}/pickup",
                                    json={"code": code})
            assert far.status_code == 409, far.text
            assert far.json()["detail"]["error"] == "rider_too_far"

            moved = await client.post("/api/dev/teleport-rider",
                                      json={"trip_id": scenario.mission_id, "target": "pickup"})
            assert moved.status_code == 200, moved.text
            body = moved.json()
            assert body["trip_id"] == scenario.mission_id
            assert body["target"] == "pickup"
            assert body["track_path"].startswith("/track/")

            trip = (await client.get(f"/api/rider/trips/{scenario.mission_id}")).json()
            assert trip["rider_lat"] is not None and trip["rider_lng"] is not None
            assert abs(float(trip["rider_lat"]) - body["lat"]) < 0.0005
            assert abs(float(trip["rider_lng"]) - body["lng"]) < 0.0005

            near = await client.post(f"/api/rider/trips/{scenario.mission_id}/pickup",
                                     json={"code": code})
            assert near.status_code == 200, near.text
            assert near.json()["status"] == "picked_up"
            return True

        assert _run(_with_app(scenario_body)) is True
        with conftest.connect() as c:
            row = c.execute("SELECT pickup_at, location_at FROM mission m JOIN rider r "
                            "ON r.user_id = m.rider_id WHERE m.mission_id = %s",
                            (scenario.mission_id,)).fetchone()
        assert row["pickup_at"] is not None
        assert row["location_at"] is not None

        # midway and the hospital gate are the other two targets, and both stay inside Dhaka
        async def other_targets(client):
            midway = await client.post("/api/dev/teleport-rider",
                                       json={"trip_id": scenario.mission_id, "target": "midway"})
            assert midway.status_code == 200, midway.text
            assert 20.5 <= midway.json()["lat"] <= 26.7 and 88.0 <= midway.json()["lng"] <= 92.7
            gate = await client.post("/api/dev/teleport-rider",
                                     json={"trip_id": scenario.mission_id, "target": "hospital"})
            assert gate.status_code == 200, gate.text
            return midway.json(), gate.json()

        midway, gate = _run(_with_app(other_targets))
        assert (midway["lat"], midway["lng"]) != (gate["lat"], gate["lng"])
    finally:
        scenario.drop()


def test_teleport_without_an_open_trip_is_404():
    async def scenario_body(client):
        res = await client.post("/api/dev/teleport-rider",
                                json={"trip_id": 99_000_002, "target": "pickup"})
        assert res.status_code == 404, res.text
        return res.json()

    assert _run(_with_app(scenario_body))["detail"]["error"] == "no_active_trip"


# ---------------------------------------------------------------- rest timer (BR030)
def test_fast_forward_clears_the_twenty_minute_rest_lock(monkeypatch):
    monkeypatch.setattr(config, "COOKIE_SECURE", False)
    scenario = Scenario().build()
    try:
        with conftest.connect() as c:
            codes = c.execute("SELECT btrim(arrival_code) AS arrival, btrim(dropoff_code) AS dropoff,"
                              " btrim(pickup_code) AS pickup FROM mission WHERE mission_id = %s",
                              (scenario.mission_id,)).fetchone()
            pickup = c.execute(
                "SELECT ST_Y(home_location::geometry) AS lat, ST_X(home_location::geometry) AS lng"
                "  FROM donor WHERE user_id = %s", (scenario.donor_id,)).fetchone()
            # the rider is standing on the pickup point, so only the timer is in the way
            c.execute("CALL set_rider_location(%s::int, %s, %s, NULL)",
                      (scenario.rider_id, pickup["lat"], pickup["lng"]))
            c.execute("CALL confirm_pickup(%s::int, %s::int, %s, NULL)",
                      (scenario.mission_id, scenario.rider_id, codes["pickup"]))

        async def scenario_body(client):
            await client.post("/api/dev/impersonate", json={"user_id": scenario.staff_id})
            arrival = await client.post(f"/api/staff/missions/{scenario.mission_id}/arrival",
                                        json={"code": codes["arrival"]})
            assert arrival.status_code == 200, arrival.text
            donated = await client.post(f"/api/staff/missions/{scenario.mission_id}/outcome",
                                        json={"outcome": "donated"})
            assert donated.status_code == 200, donated.text
            assert donated.json()["status"] == "resting"

            state = (await client.get("/api/dev/state")).json()
            trip = state["active_mission"]["trip"]
            assert trip["status"] == "resting"
            assert trip["rest_remaining_seconds"] > 0
            assert trip["arrival_code"] == codes["arrival"]
            assert trip["dropoff_code"] == codes["dropoff"]

            # the rider signs in and is refused: BR030, the 20-minute rest
            await client.post("/api/dev/impersonate", json={"user_id": scenario.rider_id})
            early = await client.post(f"/api/rider/trips/{scenario.mission_id}/drop-off",
                                      json={"code": codes["dropoff"]})
            assert early.status_code == 409, early.text
            assert early.json()["detail"]["error"] in ("rest_not_over", "BR030"), early.json()

            fast = await client.post("/api/dev/fast-forward-rest",
                                     json={"request_id": scenario.request_id})
            assert fast.status_code == 200, fast.text
            assert fast.json()["trip_id"] == scenario.mission_id
            assert fast.json()["rest_remaining_seconds"] == 0

            # the rider is already on the drop-off point (the donor's home), so only the timer moved
            done = await client.post(f"/api/rider/trips/{scenario.mission_id}/drop-off",
                                     json={"code": codes["dropoff"]})
            assert done.status_code == 200, done.text
            return True

        assert _run(_with_app(scenario_body)) is True
        with conftest.connect() as c:
            row = c.execute("SELECT status FROM mission WHERE mission_id = %s",
                            (scenario.mission_id,)).fetchone()
        assert row["status"] == "completed"
    finally:
        scenario.drop()


def test_fast_forward_without_a_donation_is_404():
    async def scenario_body(client):
        res = await client.post("/api/dev/fast-forward-rest", json={"request_id": 99_000_003})
        assert res.status_code == 404, res.text
        return res.json()

    assert _run(_with_app(scenario_body))["detail"]["error"] == "no_active_donation"


# ---------------------------------------------------------------- sample slip
def test_sample_slip_is_a_valid_image_every_time():
    async def scenario_body(client):
        first = await client.get("/api/dev/sample-slip")
        second = await client.get("/api/dev/sample-slip")
        return first, second

    first, second = _run(_with_app(scenario_body))
    assert first.status_code == 200 and second.status_code == 200
    assert first.headers["content-type"].startswith("image/")
    data = first.content
    assert data.startswith(b"\xff\xd8\xff") or data.startswith(b"\x89PNG\r\n\x1a\n"), data[:8]
    # image_hash is UNIQUE, so the same photo must never come back byte for byte
    assert hashlib.sha256(first.content).hexdigest() != hashlib.sha256(second.content).hexdigest()
    assert first.headers["cache-control"] == "no-store"
    # the committed, drawn SAMPLE slip, never a photograph left on somebody's disk
    assert data.startswith(dev_sandbox.SAMPLE_SLIP.read_bytes())
    assert dev_sandbox.SAMPLE_SLIP.parent.name == "dev_assets"


# ---------------------------------------------------------------- production lockout
def test_all_five_routes_are_404_in_production(monkeypatch):
    monkeypatch.setattr(config, "ENVIRONMENT", "production")

    async def scenario_body(client):
        calls = [
            client.get("/api/dev/state"),
            client.post("/api/dev/impersonate", json={"user_id": None}),
            client.post("/api/dev/teleport-rider", json={"target": "pickup"}),
            client.post("/api/dev/fast-forward-rest", json={}),
            client.get("/api/dev/sample-slip"),
        ]
        return [(await call).status_code for call in calls]

    statuses = _run(_with_app(scenario_body))
    assert statuses == [404, 404, 404, 404, 404], statuses


def test_require_dev_mode_reads_the_flag_at_call_time(monkeypatch):
    monkeypatch.setattr(config, "IS_PRODUCTION", False)
    monkeypatch.setattr(config, "ENVIRONMENT", "development")
    assert dev_sandbox._is_production() is False
    monkeypatch.setattr(config, "ENVIRONMENT", "production")
    assert dev_sandbox._is_production() is True
    with pytest.raises(HTTPException) as caught:
        dev_sandbox._require_dev_mode()
    assert caught.value.status_code == 404


# ---------------------------------------------------------------- one-laptop demo safety
def test_demo_mode_lifts_the_demo_limits_in_development_only(monkeypatch):
    from app import ratelimit

    def hits():
        ratelimit.reset_rate_limits()
        login = sum(bool(ratelimit.check("POST", "/api/auth/login", "1.2.3.4", "01700000000"))
                    for _ in range(40))
        family = sum(bool(ratelimit.check_phone("requests.phone", "01711000000")) for _ in range(40))
        assert bool(login) == bool(family)
        return login

    monkeypatch.setattr(config, "ENVIRONMENT", "development")
    monkeypatch.setattr(config, "DEMO_MODE", False)
    assert hits() > 0
    monkeypatch.setattr(config, "DEMO_MODE", True)
    assert hits() == 0
    for locked in ("production", "staging", "pilot"):
        monkeypatch.setattr(config, "ENVIRONMENT", locked)
        assert hits() > 0, locked


@pytest.mark.parametrize("environment, pinned", [("development", True), ("production", False)])
def test_the_laptop_location_does_not_move_a_rider_the_sandbox_placed(monkeypatch, environment, pinned):
    monkeypatch.setattr(config, "COOKIE_SECURE", False)
    scenario = Scenario().build()
    try:
        async def scenario_body(client):
            await client.post("/api/dev/impersonate", json={"user_id": scenario.rider_id})
            placed = (await client.post("/api/dev/teleport-rider",
                                        json={"trip_id": scenario.mission_id,
                                              "target": "pickup"})).json()
            monkeypatch.setattr(config, "ENVIRONMENT", environment)
            sent = await client.post("/api/rider/me/location", json={"lat": 23.70, "lng": 90.35})
            assert sent.status_code == 200, sent.text
            return placed

        placed = _run(_with_app(scenario_body))
        with conftest.connect() as c:
            lat = c.execute("SELECT ST_Y(last_location::geometry) AS lat FROM rider WHERE user_id = %s",
                            (scenario.rider_id,)).fetchone()["lat"]
        assert abs(lat - (placed["lat"] if pinned else 23.70)) < 0.0005
    finally:
        scenario.drop()


def test_not_today_is_not_counted_as_a_donor_who_cannot(monkeypatch):
    monkeypatch.setattr(config, "COOKIE_SECURE", False)
    scenario = Scenario().build()
    try:
        with conftest.connect() as c:
            token = c.execute("SELECT tracking_token FROM blood_request WHERE request_id = %s",
                              (scenario.request_id,)).fetchone()["tracking_token"]
            row = c.execute("SELECT btrim(m.arrival_code) AS arrival, btrim(m.pickup_code) AS pickup,"
                            " ST_Y(d.home_location::geometry) AS lat, ST_X(d.home_location::geometry) AS lng"
                            " FROM mission m JOIN donor d ON d.user_id = m.donor_id"
                            " WHERE m.mission_id = %s", (scenario.mission_id,)).fetchone()
            c.execute("CALL set_rider_location(%s::int, %s, %s, NULL)",
                      (scenario.rider_id, row["lat"], row["lng"]))
            c.execute("CALL confirm_pickup(%s::int, %s::int, %s, NULL)",
                      (scenario.mission_id, scenario.rider_id, row["pickup"]))
            c.execute("CALL arrival_at_counter(%s::int, %s::int, %s, NULL)",
                      (scenario.mission_id, scenario.staff_id, row["arrival"]))
            c.execute("CALL record_outcome(%s::int, %s::int, 'not_today', NULL, NULL)",
                      (scenario.mission_id, scenario.staff_id))

        async def scenario_body(client):
            return (await client.get(f"/api/track/{token}")).json()

        board = _run(_with_app(scenario_body))
        assert board["declined"] == 0 and board["accepted"] == 0
    finally:
        scenario.drop()
