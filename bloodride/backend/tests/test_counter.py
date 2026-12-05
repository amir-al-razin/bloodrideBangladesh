"""The counter and the way home (phase 1, slice 5), and the ops board (slice 7).

Everything here is the database refusing things: a wrong code, an early ride home, an outcome from
a hospital that is not yours. Each test runs in a transaction that is rolled back.
"""
import uuid

import psycopg
import pytest

from conftest import connect
from test_phase1 import a_donor, a_request, a_rider


def staff_of(conn, hospital_id=1):
    return conn.execute(
        """SELECT hs.user_id FROM hospital_staff hs WHERE hs.hospital_id = %s LIMIT 1""",
        (hospital_id,)).fetchone()["user_id"]


def a_mission_ready(conn):
    """A donor accepted, a rider took the trip, the checklist is ticked and the pickup code used.
    Returns (mission_id, rider_id, codes, request_id, donor_id)."""
    rid, _ = a_request(conn)
    donor = a_donor(conn, metres_from_hospital=2500)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 2.5)",
                 (rid, donor))
    mission = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, donor)).fetchone()["p_mission_id"]
    rider = a_rider(conn)
    codes = conn.execute("CALL accept_mission(%s, %s)", (mission, rider)).fetchone()
    conn.execute("CALL rider_checklist(%s, %s, true, true, NULL)", (mission, rider))
    conn.execute("CALL confirm_pickup(%s, %s, %s, NULL)", (mission, rider, codes["p_pickup_code"]))
    return mission, rider, codes, rid, donor


def at_the_counter(conn):
    mission, rider, codes, rid, donor = a_mission_ready(conn)
    conn.execute("CALL arrival_at_counter(%s, %s, %s, NULL)",
                 (mission, staff_of(conn), codes["p_arrival_code"]))
    return mission, rider, codes, rid, donor


# ---------- the pickup and the arrival ------------------------------------
def test_the_pickup_code_needs_the_checklist_and_the_right_digits(conn):
    rid, _ = a_request(conn)
    donor = a_donor(conn)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 1)",
                 (rid, donor))
    mission = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, donor)).fetchone()["p_mission_id"]
    rider = a_rider(conn)
    codes = conn.execute("CALL accept_mission(%s, %s)", (mission, rider)).fetchone()

    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL confirm_pickup(%s, %s, %s, NULL)",
                         (mission, rider, codes["p_pickup_code"]))
    assert exc.value.sqlstate == "BR033"                       # checklist_missing

    conn.execute("CALL rider_checklist(%s, %s, true, true, NULL)", (mission, rider))
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL confirm_pickup(%s, %s, '0000', NULL)", (mission, rider))
    assert exc.value.sqlstate == "BR032"                       # code_mismatch

    got = conn.execute("CALL confirm_pickup(%s, %s, %s, NULL)",
                       (mission, rider, codes["p_pickup_code"])).fetchone()
    assert got["p_pickup_at"] is not None
    # getting on the bike is not arriving: the mission is still en_route
    assert conn.execute("SELECT status FROM mission WHERE mission_id = %s",
                        (mission,)).fetchone()["status"] == "en_route"


def test_only_the_right_hospital_can_confirm_the_arrival(conn):
    mission, rider, codes, _, _ = a_mission_ready(conn)
    other = staff_of(conn, 2)
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL arrival_at_counter(%s, %s, %s, NULL)", (mission, other, codes["p_arrival_code"]))
    assert exc.value.sqlstate == "BR035"
    assert conn.execute("SELECT status FROM mission WHERE mission_id = %s",
                        (mission,)).fetchone()["status"] == "en_route"


def test_a_wrong_arrival_code_is_refused_and_the_right_one_works(conn):
    mission, rider, codes, _, _ = a_mission_ready(conn)
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL arrival_at_counter(%s, %s, '0000', NULL)", (mission, staff_of(conn)))
    assert exc.value.sqlstate == "BR032"
    got = conn.execute("CALL arrival_at_counter(%s, %s, %s, NULL)",
                       (mission, staff_of(conn), codes["p_arrival_code"])).fetchone()
    assert got["p_status"] == "at_hospital"


# ---------- the three buttons --------------------------------------------
def test_donated_writes_a_donation_and_moves_the_90_day_date(conn):
    mission, _, _, _, donor = at_the_counter(conn)
    row = conn.execute("CALL record_outcome(%s, %s, 'donated', NULL, NULL)",
                       (mission, staff_of(conn))).fetchone()
    assert row["p_status"] == "resting"
    assert row["p_donation_id"] is not None
    donation = conn.execute("SELECT donor_id, source, mission_id FROM donation WHERE donation_id = %s",
                            (row["p_donation_id"],)).fetchone()
    assert (donation["donor_id"], donation["source"], donation["mission_id"]) == (donor, "bloodride", mission)
    # the existing trigger set the date, not this procedure
    assert conn.execute("SELECT next_eligible_date FROM donor WHERE user_id = %s",
                        (donor,)).fetchone()["next_eligible_date"] is not None


def test_not_today_cancels_and_writes_no_donation(conn):
    mission, _, _, _, _ = at_the_counter(conn)
    row = conn.execute("CALL record_outcome(%s, %s, 'not_today', NULL, NULL)",
                       (mission, staff_of(conn))).fetchone()
    assert row["p_status"] == "cancelled"
    assert conn.execute("SELECT count(*) AS n FROM donation WHERE mission_id = %s",
                        (mission,)).fetchone()["n"] == 0


def test_cannot_accept_stops_the_alerts_for_that_donor(conn):
    mission, _, _, _, donor = at_the_counter(conn)
    row = conn.execute("CALL record_outcome(%s, %s, 'cannot_accept', NULL, NULL)",
                       (mission, staff_of(conn))).fetchone()
    assert row["p_status"] == "failed_screening"
    assert conn.execute("SELECT is_available FROM donor WHERE user_id = %s",
                        (donor,)).fetchone()["is_available"] is False


def test_an_outcome_from_another_hospital_is_refused(conn):
    mission, _, _, _, _ = at_the_counter(conn)
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL record_outcome(%s, %s, 'donated', NULL, NULL)", (mission, staff_of(conn, 2)))
    assert exc.value.sqlstate == "BR035"


def test_nobody_types_a_reason(conn):
    """There is no parameter for a reason, so there is nothing to leak. This test is the contract."""
    mission, _, _, _, _ = at_the_counter(conn)
    with pytest.raises(psycopg.Error):
        conn.execute("CALL record_outcome(%s, %s, 'donated', NULL, NULL, 'low haemoglobin')",
                     (mission, staff_of(conn)))


# ---------- the rest and the ride home -----------------------------------
def test_the_ride_home_is_locked_for_twenty_minutes(conn):
    mission, _, _, _, _ = at_the_counter(conn)
    conn.execute("CALL record_outcome(%s, %s, 'donated', NULL, NULL)", (mission, staff_of(conn)))
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL unlock_return(%s, NULL, NULL, NULL)", (mission,))
    assert exc.value.sqlstate == "BR030"
    assert conn.execute("SELECT status FROM mission WHERE mission_id = %s",
                        (mission,)).fetchone()["status"] == "resting"


def test_after_the_rest_the_way_home_is_written_with_its_own_fare(conn):
    mission, _, _, _, _ = at_the_counter(conn)
    conn.execute("CALL record_outcome(%s, %s, 'donated', NULL, NULL)", (mission, staff_of(conn)))
    conn.execute("UPDATE mission SET donated_at = now() - interval '21 minutes' WHERE mission_id = %s", (mission,))
    row = conn.execute("CALL unlock_return(%s, NULL, NULL, NULL)", (mission,)).fetchone()
    assert row["p_status"] == "returning"
    assert row["p_fare_bdt"] > 0
    legs = conn.execute("SELECT leg_no, direction, quoted_fare_bdt FROM trip WHERE mission_id = %s ORDER BY leg_no",
                        (mission,)).fetchall()
    assert [l["leg_no"] for l in legs] == [1, 2]
    assert legs[1]["direction"] == "return"
    # pressing it twice changes nothing and does not write a second leg
    again = conn.execute("CALL unlock_return(%s, NULL, NULL, NULL)", (mission,)).fetchone()
    assert again["p_minutes_left"] == 0
    assert conn.execute("SELECT count(*) AS n FROM trip WHERE mission_id = %s",
                        (mission,)).fetchone()["n"] == 2


def test_the_check_in_word_reaches_ops_only_when_it_is_unwell(conn):
    mission, _, _, _, donor = at_the_counter(conn)
    donation = conn.execute("CALL record_outcome(%s, %s, 'donated', NULL, NULL)",
                            (mission, staff_of(conn))).fetchone()["p_donation_id"]
    conn.execute("CALL record_check_in(%s, %s, 'fine', NULL, NULL)", (donation, donor))
    assert conn.execute("SELECT count(*) AS n FROM v_ops_attention WHERE kind = 'unwell_donor'").fetchone()["n"] == 0
    conn.execute("CALL record_check_in(%s, %s, 'unwell', 'dizzy in the evening', NULL)", (donation, donor))
    assert conn.execute("SELECT count(*) AS n FROM v_ops_attention WHERE kind = 'unwell_donor'").fetchone()["n"] == 1


def test_the_certificate_row_carries_the_hospital_and_the_date(conn):
    mission, _, _, _, donor = at_the_counter(conn)
    donation = conn.execute("CALL record_outcome(%s, %s, 'donated', NULL, NULL)",
                            (mission, staff_of(conn))).fetchone()["p_donation_id"]
    cert = conn.execute("SELECT * FROM v_certificate WHERE donation_id = %s AND donor_id = %s",
                        (donation, donor)).fetchone()
    assert cert["hospital"] and cert["donated_on"] == conn.execute("SELECT current_date AS d").fetchone()["d"]


# ---------- ops: the car fallback and the board --------------------------
def test_a_trip_with_no_rider_can_be_given_a_car(conn):
    rid, _ = a_request(conn)
    donor = a_donor(conn)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 1)",
                 (rid, donor))
    mission = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, donor)).fetchone()["p_mission_id"]
    ops = conn.execute("SELECT user_id FROM app_user WHERE account_type = 'admin' LIMIT 1").fetchone()["user_id"]
    got = conn.execute("CALL book_car(%s, %s, NULL)", (mission, ops)).fetchone()
    assert got["p_car_booked_at"] is not None
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL book_car(%s, %s, NULL)", (mission, ops))     # already booked, no rider: still ok?
    assert exc.value.sqlstate in ("BR031",)


def test_the_ops_board_lists_a_trip_that_stopped_moving(conn):
    mission, _, _, _, _ = a_mission_ready(conn)                 # en_route, rider assigned
    conn.execute("UPDATE mission SET created_at = now() - interval '40 minutes' WHERE mission_id = %s", (mission,))
    conn.execute("""UPDATE mission_event SET changed_at = now() - interval '40 minutes'
                     WHERE mission_id = %s""", (mission,))
    rows = conn.execute("SELECT kind FROM v_ops_attention WHERE id = %s AND kind = 'stalled_trip'", (mission,)).fetchall()
    assert len(rows) == 1


def test_a_leader_view_never_carries_health_and_a_leader_cannot_remove_an_outsider(conn):
    """The leader's data source has no health, and the delete is scoped by their own circle."""
    circle = conn.execute("SELECT community_id FROM community ORDER BY community_id LIMIT 1").fetchone()["community_id"]
    leader = conn.execute("SELECT user_id FROM app_user WHERE account_type = 'leader' LIMIT 1").fetchone()["user_id"]
    inside = a_donor(conn, verdict="cannot")
    conn.execute("INSERT INTO community_member (community_id, user_id, proven_by) VALUES (%s, %s, 'leader')",
                 (circle, inside))
    columns = {c["column_name"] for c in conn.execute(
        "SELECT column_name FROM information_schema.columns WHERE table_name = 'v_circle_health'")}
    assert not columns & {"verdict", "wait_until", "decided_at"}
    # a leader of a different circle gets nothing back when they try to remove this donor
    other = conn.execute("""SELECT user_id FROM app_user
                             WHERE account_type = 'leader' AND user_id <> %s LIMIT 1""", (leader,)).fetchone()
    if other:
        deleted = conn.execute(
            """DELETE FROM community_member WHERE user_id = %s
                AND community_id = (SELECT community_id FROM app_user WHERE user_id = %s)""",
            (inside, other["user_id"])).rowcount
        assert deleted == 0


def test_a_donor_cannot_be_on_two_trips_at_once(conn):
    """The database refuses a second active mission for the same donor, whatever the page allows."""
    mission, _, _, rid, donor = a_mission_ready(conn)
    second, _ = a_request(conn)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 1)",
                 (second, donor))
    with pytest.raises(psycopg.errors.UniqueViolation):
        with conn.transaction():                 # savepoint, so the test can keep going after the error
            conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (second, donor))
    # and the donor is not alerted for the second request while on the first
    conn.execute("DELETE FROM donor_alert WHERE request_id = %s AND donor_id = %s", (second, donor))
    assert donor not in [r["donor_id"] for r in conn.execute("SELECT donor_id FROM donors_in_ring(%s, 50)", (second,))]


def test_a_rider_is_tracked_only_while_a_trip_is_open(conn):
    mission, rider, _, _, _ = a_mission_ready(conn)      # en_route, so a trip is open
    got = conn.execute("CALL set_rider_location(%s, 23.7337, 90.3929, NULL)", (rider,)).fetchone()
    assert got["p_at"] is not None
    row = conn.execute("SELECT location_at, ST_Y(last_location::geometry) AS lat FROM rider WHERE user_id = %s",
                       (rider,)).fetchone()
    assert abs(row["lat"] - 23.7337) < 0.0001

    idle = a_rider(conn)                                  # no active trip
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL set_rider_location(%s, 23.7, 90.4, NULL)", (idle,))
    assert exc.value.sqlstate == "BR038"


def test_a_rider_cannot_take_a_trip_whose_request_died(conn):
    """The donor may have dropped, or the hospital cancelled, while the trip was waiting."""
    rid, _ = a_request(conn)
    donor = a_donor(conn)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 1)",
                 (rid, donor))
    mission = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, donor)).fetchone()["p_mission_id"]
    conn.execute("UPDATE blood_request SET status = 'cancelled' WHERE request_id = %s", (rid,))
    rider = a_rider(conn)
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL accept_mission(%s, %s)", (mission, rider))
    assert exc.value.sqlstate == "BR006"


def test_the_attention_list_follows_the_urgency_not_a_flat_fifteen(conn):
    """An emergency waiting 6 minutes is late. A scheduled one waiting 6 minutes is not."""
    def waiting(urgency, minutes):
        rid, _ = a_request(conn, approve=False)
        conn.execute("UPDATE blood_request SET urgency = %s, created_at = now() - make_interval(mins => %s)"
                     " WHERE request_id = %s", (urgency, minutes, rid))
        return rid

    emergency = waiting("emergency", 6)
    scheduled = waiting("scheduled", 6)
    flagged = [r["id"] for r in conn.execute(
        "SELECT id FROM v_ops_attention WHERE kind = 'late_approval'").fetchall()]
    assert emergency in flagged
    assert scheduled not in flagged
