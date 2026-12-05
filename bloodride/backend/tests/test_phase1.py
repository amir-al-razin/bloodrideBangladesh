"""Phase 1 (1 Dec): circles and proven membership, referral, the health gate that lives in the
database, masked messages, the fare quote and rider dispatch.

Each test runs inside a transaction that is rolled back, so the sample data is never touched.
Run them with `bash scripts/test.sh`, which builds a throwaway database first."""
import threading
import uuid

import psycopg
import pytest

from conftest import connect

HOSPITAL = 1          # Dhaka Medical College Hospital


# ---------- helpers -------------------------------------------------------
def tag():
    return uuid.uuid4().hex


def a_community(conn, kind="institution"):
    """A fresh circle, so a test never depends on the sample circles."""
    name = "Test Circle " + tag()[:8]
    return conn.execute(
        "INSERT INTO community (name, kind, location, join_policy) VALUES (%s, %s, ST_MakePoint(90.39, 23.73)::geography, %s)"
        " RETURNING community_id", (name, kind, "invite")).fetchone()["community_id"]


def an_invite(conn, community_id, kind="family"):
    code = ("TEST-" + tag()[:6]).upper()
    conn.execute("INSERT INTO community_invite (code, community_id, kind) VALUES (%s, %s, %s)",
                 (code, community_id, kind))
    return code


def a_donor(conn, group="AB-", metres_from_hospital=1000, community_id=None, verdict="can_donate",
            wait_until=None, valid_until=None, max_km=15, quiet_hours=None, alerts_per_week=3):
    """A donor at an exact distance from the hospital, with a health verdict unless told otherwise."""
    t = tag()
    phone = "0161" + str(abs(hash(t)) % 10_000_000).rjust(7, "0")[:7]
    uid = conn.execute(
        "INSERT INTO app_user (full_name, phone, password_hash, account_type)"
        " VALUES (%s, %s, crypt('x', gen_salt('bf')), 'member') RETURNING user_id",
        ("Donor " + t[:6], phone)).fetchone()["user_id"]
    conn.execute(
        """INSERT INTO donor (user_id, blood_group, home_location, max_km, quiet_hours, alerts_per_week)
           SELECT %s, %s, ST_Project(h.location::geography, %s, radians(45))::geography, %s, %s, %s
             FROM hospital h WHERE h.hospital_id = %s""",
        (uid, group, metres_from_hospital, max_km, quiet_hours, alerts_per_week, HOSPITAL))
    if community_id:
        conn.execute("INSERT INTO community_member (community_id, user_id, proven_by) VALUES (%s, %s, 'invite_code')",
                     (community_id, uid))
    if verdict:
        conn.execute("""INSERT INTO health_verdict (donor_id, verdict, wait_until, valid_until)
                        VALUES (%s, %s, %s, %s)""", (uid, verdict, wait_until, valid_until))
    return uid


def a_request(conn, group="AB-", community_id=None, family_code=None, approve=True):
    t = tag()
    row = conn.execute(
        "CALL submit_request(%s, 'Test Patient', %s, %s, 1, 'urgent', now() + interval '1 day',"
        " 'test.png', %s, %s, %s)",
        (HOSPITAL, "0162" + str(abs(hash(t)) % 10_000_000).rjust(7, "0")[:7], group, t,
         community_id, family_code)).fetchone()
    rid, token = row["p_request_id"], row["p_token"]
    if approve:
        slip = conn.execute("SELECT slip_id FROM blood_request WHERE request_id = %s", (rid,)).fetchone()["slip_id"]
        conn.execute("CALL review_slip(%s, 1, true)", (slip,))
    return rid, token


# ---------- circles and proven membership --------------------------------
def test_a_circle_claim_without_a_code_is_kept_but_not_trusted(conn):
    circle = a_community(conn)
    rid, _ = a_request(conn, community_id=circle, family_code="NOT-A-REAL-CODE")
    row = conn.execute("SELECT community_id, community_verified FROM blood_request WHERE request_id = %s",
                       (rid,)).fetchone()
    assert row["community_id"] == circle
    assert row["community_verified"] is False


def test_a_family_code_verifies_the_claim_and_can_only_be_used_once(conn):
    circle = a_community(conn)
    code = an_invite(conn, circle, kind="family")
    conn.execute("UPDATE community_invite SET uses_left = 1 WHERE code = %s", (code,))
    rid, _ = a_request(conn, community_id=circle, family_code=code)
    assert conn.execute("SELECT community_verified FROM blood_request WHERE request_id = %s",
                        (rid,)).fetchone()["community_verified"] is True
    # the single use is gone: the next family with the same code is unverified
    rid2, _ = a_request(conn, community_id=circle, family_code=code)
    assert conn.execute("SELECT community_verified FROM blood_request WHERE request_id = %s",
                        (rid2,)).fetchone()["community_verified"] is False


def test_no_round_zero_without_a_verified_claim(conn):
    circle = a_community(conn)
    a_donor(conn, community_id=circle, metres_from_hospital=40000)
    rid, _ = a_request(conn, community_id=circle, family_code=None)
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():                                  # savepoint: the test continues after the error
            conn.execute("SELECT send_circle_wave(%s)", (rid,))
    assert exc.value.sqlstate == "BR017"
    assert conn.execute("SELECT count(*) AS n FROM donor_alert WHERE request_id = %s",
                        (rid,)).fetchone()["n"] == 0


def test_round_zero_reaches_the_circle_before_the_map_circle(conn):
    circle = a_community(conn)
    code = an_invite(conn, circle, kind="family")
    far_in_circle = a_donor(conn, community_id=circle, metres_from_hospital=40000, max_km=45)  # 40 km, same circle
    near_stranger = a_donor(conn, community_id=None, metres_from_hospital=900)       # 900 m, no circle
    rid, _ = a_request(conn, community_id=circle, family_code=code)

    assert conn.execute("SELECT send_circle_wave(%s)", (rid,)).fetchone()["send_circle_wave"] == 1
    alerts = conn.execute("SELECT donor_id, round_no FROM donor_alert WHERE request_id = %s", (rid,)).fetchall()
    assert [(a["donor_id"], a["round_no"]) for a in alerts] == [(far_in_circle, 0)]

    conn.execute("CALL send_alert_wave(%s, 5, 10)", (rid,))                 # the usual first map circle
    rows = {(r["donor_id"], r["round_no"]) for r in
            conn.execute("SELECT donor_id, round_no FROM donor_alert WHERE request_id = %s", (rid,))}
    assert (near_stranger, 1) in rows                                     # the stranger is reached later
    assert (far_in_circle, 0) in rows                                     # and nobody is alerted twice


def test_a_leader_view_counts_members_and_cannot_see_health(conn):
    circle = a_community(conn, kind="club")
    a_donor(conn, community_id=circle, verdict="cannot")
    a_donor(conn, community_id=circle, verdict="can_donate")
    row = conn.execute("SELECT members, available FROM v_circle_health WHERE community_id = %s",
                       (circle,)).fetchone()
    assert row["members"] == 2 and row["available"] == 2
    columns = {c["column_name"] for c in conn.execute(
        "SELECT column_name FROM information_schema.columns WHERE table_name = 'v_circle_health'")}
    assert not columns & {"verdict", "wait_until", "decided_at"}           # no health, by construction


# ---------- referral ------------------------------------------------------
def test_an_invite_code_gives_membership_and_a_referral_row(conn):
    circle = a_community(conn)
    inviter = a_donor(conn, community_id=circle)
    code = an_invite(conn, circle, kind="member")
    conn.execute("UPDATE community_invite SET created_by = %s WHERE code = %s", (inviter, code))
    phone = "0163" + str(abs(hash(tag())) % 10_000_000).rjust(7, "0")[:7]
    invitee = conn.execute(
        "CALL register_donor('Invited Donor', %s, 'secret1', 'O+', 23.73, 90.39, NULL, %s)",
        (phone, code)).fetchone()["p_user_id"]

    assert conn.execute("SELECT proven_by FROM community_member WHERE user_id = %s AND community_id = %s",
                        (invitee, circle)).fetchone()["proven_by"] == "invite_code"
    assert conn.execute("SELECT inviter_id FROM referral WHERE invitee_id = %s",
                        (invitee,)).fetchone()["inviter_id"] == inviter
    # and the new donor has NO health verdict: nothing is assumed on their behalf
    assert conn.execute("SELECT count(*) AS n FROM health_verdict WHERE donor_id = %s",
                        (invitee,)).fetchone()["n"] == 0


def test_a_bad_invite_code_is_refused(conn):
    with pytest.raises(psycopg.Error) as exc:
        conn.execute("CALL register_donor('Nope', '01640000001', 'secret1', 'O+', 23.73, 90.39, NULL, 'JOIN-NOPE')")
    assert exc.value.sqlstate == "BR018"


# ---------- the health gate ----------------------------------------------
def test_a_donor_waiting_cannot_accept(conn):
    rid, _ = a_request(conn)
    conn.execute("CALL send_alert_wave(%s, 5, 10)", (rid,))
    waiting = a_donor(conn, verdict="wait", wait_until="2030-01-01")
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 1)",
                 (rid, waiting))
    with pytest.raises(psycopg.Error) as exc:
        conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, waiting))
    assert exc.value.sqlstate == "BR020"


def test_a_donor_with_no_verdict_cannot_accept(conn):
    rid, _ = a_request(conn)
    unasked = a_donor(conn, verdict=None)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 1)",
                 (rid, unasked))
    with pytest.raises(psycopg.Error) as exc:
        conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, unasked))
    assert exc.value.sqlstate == "BR020"


def test_a_donor_who_may_not_donate_is_never_alerted(conn):
    rid, _ = a_request(conn)
    sick = a_donor(conn, verdict="cannot", metres_from_hospital=300)
    alerted = [r["donor_id"] for r in conn.execute("SELECT donor_id FROM donors_in_ring(%s, 5)", (rid,))]
    assert sick not in alerted


def test_the_verdict_is_computed_and_the_answers_are_thrown_away(conn):
    donor = a_donor(conn, verdict=None)
    assert conn.execute("CALL set_health_verdict(%s, ARRAY[]::text[])",
                        (donor,)).fetchone()["p_verdict"] == "can_donate"
    assert conn.execute("CALL set_health_verdict(%s, ARRAY['fever_2w'])",
                        (donor,)).fetchone()["p_verdict"] == "wait"
    row = conn.execute("SELECT wait_until FROM health_verdict WHERE donor_id = %s", (donor,)).fetchone()
    assert row["wait_until"] is not None
    assert conn.execute("CALL set_health_verdict(%s, ARRAY['ever_hiv'])",
                        (donor,)).fetchone()["p_verdict"] == "cannot"
    assert conn.execute("SELECT wait_until FROM health_verdict WHERE donor_id = %s",
                        (donor,)).fetchone()["wait_until"] is None
    columns = {c["column_name"] for c in conn.execute(
        "SELECT column_name FROM information_schema.columns WHERE table_name = 'health_verdict'")}
    assert columns == {"donor_id", "verdict", "wait_until", "valid_until", "decided_at"}


# ---------- privileges ----------------------------------------------------
def test_a_donor_role_sees_only_itself_and_never_health(conn):
    me = a_donor(conn)
    other = a_donor(conn)
    conn.execute("SET LOCAL ROLE bloodride_donor")
    conn.execute("SELECT set_config('bloodride.uid', %s, true)", (str(me),))
    assert [r["user_id"] for r in conn.execute("SELECT user_id FROM donor")] == [me]
    assert conn.execute("SELECT count(*) AS n FROM health_verdict WHERE donor_id = %s",
                        (other,)).fetchone()["n"] == 0
    conn.execute("RESET ROLE")


def test_ops_sees_every_circle_and_every_row(conn):
    a_donor(conn)
    conn.execute("SET LOCAL ROLE bloodride_ops")
    assert conn.execute("SELECT count(*) AS n FROM donor").fetchone()["n"] > 3000
    conn.execute("RESET ROLE")


# ---------- fare and ride -------------------------------------------------
def test_the_fare_follows_the_published_rate_with_a_floor(conn):
    assert conn.execute("SELECT quote_fare(0.4, 3)").fetchone()["quote_fare"] == 50       # floor wins
    assert conn.execute("SELECT quote_fare(5, 17)").fetchone()["quote_fare"] == 109       # 25 + 75 + 8.5
    assert conn.execute("SELECT est_km, est_min FROM road_estimate(10000)").fetchone()["est_km"] == 14.0


def an_accepted_mission(conn):
    rid, _ = a_request(conn)
    donor = a_donor(conn, metres_from_hospital=3000)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 3)",
                 (rid, donor))
    mission = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, donor)).fetchone()["p_mission_id"]
    return rid, donor, mission


def a_rider(conn):
    t = tag()
    phone = "0191" + str(abs(hash(t)) % 10_000_000).rjust(7, "0")[:7]
    uid = conn.execute("INSERT INTO app_user (full_name, phone, password_hash, account_type)"
                       " VALUES (%s, %s, crypt('x', gen_salt('bf')), 'member') RETURNING user_id",
                       ("Rider " + t[:6], phone)).fetchone()["user_id"]
    conn.execute("INSERT INTO rider (user_id, licence_no, plate_no, on_duty) VALUES (%s, %s, %s, true)",
                 (uid, "DL-" + t[:8], "HA-" + t[:8]))
    return uid


def test_a_rider_accepts_and_the_trip_is_quoted_with_two_codes(conn):
    _, _, mission = an_accepted_mission(conn)
    rider = a_rider(conn)
    row = conn.execute("CALL accept_mission(%s, %s)", (mission, rider)).fetchone()
    assert row["p_fare_bdt"] > 0
    assert len(row["p_pickup_code"]) == 4 and len(row["p_dropoff_code"]) == 4
    trip = conn.execute("SELECT leg_no, direction, quoted_fare_bdt FROM trip WHERE mission_id = %s",
                        (mission,)).fetchone()
    assert (trip["leg_no"], trip["direction"], trip["quoted_fare_bdt"]) == (1, "to_hospital", row["p_fare_bdt"])
    assert conn.execute("SELECT status FROM mission WHERE mission_id = %s",
                        (mission,)).fetchone()["status"] == "en_route"


def test_a_rider_never_sees_the_house_before_accepting(conn):
    _, _, mission = an_accepted_mission(conn)
    a_rider(conn)
    columns = set(conn.execute("SELECT * FROM rider_candidates(%s, 100)", (mission,)).fetchone().keys())
    assert columns == {"rider_id", "full_name", "distance_km", "plate_no"}


def test_two_riders_accept_at_the_same_moment_and_exactly_one_wins():
    """The race has to be seen by two real connections, so this one commits its own rows and cleans
    up after itself (the same shape as conftest's verified_request)."""
    t = tag()
    phones = ["016" + str(abs(hash(t + str(i))) % 10_000_000).rjust(8, "0")[:8] for i in range(4)]
    with connect() as c:
        rid = c.execute("CALL submit_request(1, 'Race Patient', %s, 'AB-', 1, 'urgent',"
                        " now() + interval '1 day', 'race.png', %s)", (phones[0], t)).fetchone()["p_request_id"]
        slip = c.execute("SELECT slip_id FROM blood_request WHERE request_id = %s", (rid,)).fetchone()["slip_id"]
        c.execute("CALL review_slip(%s, 1, true)", (slip,))
        donor = c.execute("INSERT INTO app_user (full_name, phone, password_hash, account_type)"
                          " VALUES ('Race Donor', %s, crypt('x', gen_salt('bf')), 'member') RETURNING user_id",
                          (phones[1],)).fetchone()["user_id"]
        c.execute("""INSERT INTO donor (user_id, blood_group, home_location)
                     SELECT %s, 'AB-', ST_Project(h.location::geography, 3000, radians(30))::geography
                       FROM hospital h WHERE h.hospital_id = 1""", (donor,))
        c.execute("INSERT INTO health_verdict (donor_id, verdict, valid_until)"
                  " VALUES (%s, 'can_donate', current_date + 90)", (donor,))
        c.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 1)",
                  (rid, donor))
        mission = c.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, donor)).fetchone()["p_mission_id"]
        riders = []
        for i, phone in enumerate(phones[2:]):
            uid = c.execute("INSERT INTO app_user (full_name, phone, password_hash, account_type)"
                            " VALUES (%s, %s, crypt('x', gen_salt('bf')), 'member') RETURNING user_id",
                            (f"Race Rider {i}", phone)).fetchone()["user_id"]
            c.execute("INSERT INTO rider (user_id, licence_no, plate_no, on_duty) VALUES (%s, %s, %s, true)",
                      (uid, "DL-" + t[:6] + str(i), "HA-" + t[:6] + str(i)))
            riders.append(uid)

    start = threading.Barrier(2)
    won, refused = [], []

    def take(rider_id):
        try:
            with connect() as c:
                start.wait()                                        # both press at the same instant
                c.execute("CALL accept_mission(%s, %s)", (mission, rider_id))
                won.append(rider_id)
        except psycopg.Error as exc:
            refused.append(exc.sqlstate)

    try:
        threads = [threading.Thread(target=take, args=(r,)) for r in riders]
        for th in threads:
            th.start()
        for th in threads:
            th.join(timeout=20)
        assert len(won) == 1, (won, refused)
        assert refused in (["BR022"], ["BR024"]), refused        # taken, or that rider is busy
        with connect() as c:
            assert c.execute("SELECT rider_id FROM mission WHERE mission_id = %s",
                             (mission,)).fetchone()["rider_id"] == won[0]
    finally:
        with connect() as c:
            c.execute("DELETE FROM message WHERE request_id = %s", (rid,))
            c.execute("DELETE FROM trip WHERE mission_id = %s", (mission,))
            c.execute("DELETE FROM mission WHERE request_id = %s", (rid,))
            c.execute("DELETE FROM donor_alert WHERE request_id = %s", (rid,))
            c.execute("DELETE FROM blood_request WHERE request_id = %s", (rid,))
            c.execute("DELETE FROM requisition_slip WHERE image_hash = %s", (t,))
            c.execute("DELETE FROM rider WHERE user_id = ANY(%s)", (riders,))
            c.execute("DELETE FROM donor WHERE user_id = %s", (donor,))
            c.execute("DELETE FROM app_user WHERE user_id = ANY(%s)", (riders + [donor],))


def test_a_rider_cannot_hold_two_trips(conn):
    _, _, mission_one = an_accepted_mission(conn)
    _, _, mission_two = an_accepted_mission(conn)
    rider = a_rider(conn)
    conn.execute("CALL accept_mission(%s, %s)", (mission_one, rider))
    with pytest.raises(psycopg.Error) as exc:
        conn.execute("CALL accept_mission(%s, %s)", (mission_two, rider))
    assert exc.value.sqlstate == "BR024"


# ---------- masked messages ----------------------------------------------
def test_a_donor_on_the_request_can_message_and_a_stranger_cannot(conn):
    rid, donor, _ = an_accepted_mission(conn)
    assert conn.execute("CALL send_message(%s, %s, '  I am on my way  ')",
                        (rid, donor)).fetchone()["p_message_id"] is not None
    body = conn.execute("SELECT body, from_role FROM v_request_messages WHERE request_id = %s",
                        (rid,)).fetchone()
    assert (body["body"], body["from_role"]) == ("I am on my way", "donor")
    stranger = a_donor(conn)
    with pytest.raises(psycopg.Error) as exc:
        conn.execute("CALL send_message(%s, %s, 'hello')", (rid, stranger))
    assert exc.value.sqlstate == "BR025"


def test_the_thread_closes_when_the_request_closes(conn):
    rid, donor, _ = an_accepted_mission(conn)
    conn.execute("UPDATE blood_request SET status = 'closed' WHERE request_id = %s", (rid,))
    with pytest.raises(psycopg.Error) as exc:
        conn.execute("CALL send_message(%s, %s, 'still here?')", (rid, donor))
    assert exc.value.sqlstate == "BR006"


# ---------- the donor's own limits (slice 6) ------------------------------
def test_quiet_hours_suppress_an_urgent_alert_but_never_an_emergency(conn):
    """A donor who asked for quiet hours still gets an emergency: at 3 am a haemorrhage is still one."""
    quiet = "00:00-23:59"                      # quiet all day, so the test does not depend on the clock
    donor = a_donor(conn, quiet_hours=quiet, metres_from_hospital=500)
    rid, _ = a_request(conn, approve=True)     # 'urgent'
    assert donor not in [r["donor_id"] for r in conn.execute("SELECT donor_id FROM donors_in_ring(%s, 10)", (rid,))]

    emergency, _ = a_request(conn, approve=False)
    conn.execute("UPDATE blood_request SET urgency = 'emergency' WHERE request_id = %s", (emergency,))
    assert donor in [r["donor_id"] for r in conn.execute("SELECT donor_id FROM donors_in_ring(%s, 10)", (emergency,))]


def test_a_donor_is_never_alerted_further_than_they_agreed(conn):
    far = a_donor(conn, metres_from_hospital=9000, max_km=5)
    near = a_donor(conn, metres_from_hospital=2000, max_km=5)
    rid, _ = a_request(conn)
    alerted = [r["donor_id"] for r in conn.execute("SELECT donor_id FROM donors_in_ring(%s, 20)", (rid,))]
    assert near in alerted and far not in alerted


def test_the_weekly_cap_holds_and_the_eighth_day_does_not(conn):
    donor = a_donor(conn)
    for _ in range(2):                                    # their limit is 2 by default in this helper
        pass
    conn.execute("UPDATE donor SET alerts_per_week = 2 WHERE user_id = %s", (donor,))
    for i in range(2):
        other, _ = a_request(conn)
        conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 1)",
                     (other, donor))
    third, _ = a_request(conn)
    assert donor not in [r["donor_id"] for r in conn.execute("SELECT donor_id FROM donors_in_ring(%s, 10)", (third,))]
    # a week later the same donor is eligible again
    conn.execute("UPDATE donor_alert SET sent_at = now() - interval '8 days' WHERE donor_id = %s", (donor,))
    assert donor in [r["donor_id"] for r in conn.execute("SELECT donor_id FROM donors_in_ring(%s, 10)", (third,))]


def test_quiet_hours_wrap_over_midnight_and_respect_the_boundaries(conn):
    """Asked at a chosen minute, so the test does not depend on when it runs."""
    def quiet(window, at):
        return conn.execute("SELECT in_quiet_hours(%s, %s::time) AS q", (window, at)).fetchone()["q"]

    assert quiet("22:00-07:00", "23:30") is True     # night
    assert quiet("22:00-07:00", "02:00") is True     # after midnight, still inside
    assert quiet("22:00-07:00", "06:59") is True
    assert quiet("22:00-07:00", "07:00") is False    # the end is exclusive
    assert quiet("22:00-07:00", "21:59") is False
    assert quiet("13:00-14:00", "13:30") is True     # a window that does not wrap
    assert quiet("13:00-14:00", "14:01") is False
    assert quiet("00:00-23:59", "12:00") is True
    assert quiet(None, "12:00") is False            # no quiet hours set
    assert quiet("nonsense", "12:00") is False      # garbage is not a lockout


# ---------- reporting and the call relay (slice 2) ------------------------
def test_two_independent_reports_block_an_account_and_one_does_not(conn):
    def a_requester(conn):
        rid, _ = a_request(conn)
        who = conn.execute("SELECT requester_id FROM blood_request WHERE request_id = %s",
                           (rid,)).fetchone()["requester_id"]
        return rid, who

    rid, requester = a_requester(conn)
    one, two = a_donor(conn), a_donor(conn)
    for d in (one, two):
        conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 0, 1)",
                     (rid, d))

    first = conn.execute("CALL report_user(%s, %s, %s, 'pressure', NULL, NULL)",
                         (rid, one, requester)).fetchone()
    assert (first["p_reports"], first["p_blocked"]) == (1, False)
    assert conn.execute("SELECT is_blocked FROM app_user WHERE user_id = %s",
                        (requester,)).fetchone()["is_blocked"] is False

    second = conn.execute("CALL report_user(%s, %s, %s, 'spam', NULL, NULL)",
                          (rid, two, requester)).fetchone()
    assert (second["p_reports"], second["p_blocked"]) == (2, True)
    assert conn.execute("SELECT is_blocked FROM app_user WHERE user_id = %s",
                        (requester,)).fetchone()["is_blocked"] is True


def test_one_angry_person_cannot_block_anyone_alone(conn):
    rid, _ = a_request(conn)
    target = conn.execute("SELECT requester_id FROM blood_request WHERE request_id = %s",
                          (rid,)).fetchone()["requester_id"]
    donor = a_donor(conn)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 0, 1)",
                 (rid, donor))
    for reason in ("pressure", "spam", "offensive"):        # same pair, three times
        row = conn.execute("CALL report_user(%s, %s, %s, %s, NULL, NULL)",
                           (rid, donor, target, reason)).fetchone()
        assert (row["p_reports"], row["p_blocked"]) == (1, False)
    assert conn.execute("SELECT is_blocked FROM app_user WHERE user_id = %s",
                        (target,)).fetchone()["is_blocked"] is False


def test_a_stranger_cannot_report_anyone(conn):
    rid, _ = a_request(conn)
    stranger = a_donor(conn)
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL report_user(%s, %s, %s, 'spam', NULL, NULL)",
                         (rid, stranger, conn.execute("SELECT requester_id FROM blood_request WHERE request_id = %s",
                                                      (rid,)).fetchone()["requester_id"]))
    assert exc.value.sqlstate == "BR037"


def test_a_donor_can_ask_for_a_call_and_ops_can_close_it(conn):
    rid, donor, _ = an_accepted_mission(conn)
    relay = conn.execute("CALL request_call(%s, %s, 'my phone is off', NULL)",
                         (rid, donor)).fetchone()["p_relay_id"]
    assert relay is not None
    ops = conn.execute("SELECT user_id FROM app_user WHERE account_type = 'admin' LIMIT 1").fetchone()["user_id"]
    conn.execute("CALL close_relay(%s, %s)", (relay, ops))
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL close_relay(%s, %s)", (relay, ops))
    assert exc.value.sqlstate == "BR036"
