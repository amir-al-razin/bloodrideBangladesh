"""Package 2: hospital counter lifecycle rules for arrival codes."""
from test_counter import a_mission_ready, at_the_counter, staff_of


def _arrival_code(conn, mission_id: int):
    return conn.execute(
        "SELECT arrival_code FROM mission WHERE mission_id = %s", (mission_id,)
    ).fetchone()["arrival_code"]


def test_arrival_code_stays_until_mission_closes(conn):
    mission, _, codes, _, _ = a_mission_ready(conn)
    assert _arrival_code(conn, mission) == codes["p_arrival_code"]

    conn.execute("CALL arrival_at_counter(%s, %s, %s, NULL)", (mission, staff_of(conn), codes["p_arrival_code"]))
    assert _arrival_code(conn, mission) == codes["p_arrival_code"]

    conn.execute("CALL record_outcome(%s, %s, 'donated', NULL, NULL)", (mission, staff_of(conn)))
    assert _arrival_code(conn, mission) == codes["p_arrival_code"]

    conn.execute("UPDATE mission SET donated_at = now() - interval '21 minutes' WHERE mission_id = %s", (mission,))
    conn.execute("CALL unlock_return(%s, NULL, NULL, NULL)", (mission,))
    assert _arrival_code(conn, mission) == codes["p_arrival_code"]


def test_arrival_code_clears_when_mission_completes(conn):
    mission, _, _, _, _ = at_the_counter(conn)
    conn.execute("CALL record_outcome(%s, %s, 'donated', NULL, NULL)", (mission, staff_of(conn)))
    conn.execute("UPDATE mission SET donated_at = now() - interval '21 minutes' WHERE mission_id = %s", (mission,))
    conn.execute("CALL unlock_return(%s, NULL, NULL, NULL)", (mission,))
    conn.execute("UPDATE mission SET status = 'completed' WHERE mission_id = %s", (mission,))
    assert _arrival_code(conn, mission) is None


def test_arrival_code_clears_when_mission_cancelled(conn):
    mission, _, _, _, _ = at_the_counter(conn)
    row = conn.execute("CALL record_outcome(%s, %s, 'not_today', NULL, NULL)", (mission, staff_of(conn))).fetchone()
    assert row["p_status"] == "cancelled"
    assert _arrival_code(conn, mission) is None


def test_arrival_code_clears_when_screening_fails(conn):
    mission, _, _, _, _ = at_the_counter(conn)
    row = conn.execute("CALL record_outcome(%s, %s, 'cannot_accept', NULL, NULL)", (mission, staff_of(conn))).fetchone()
    assert row["p_status"] == "failed_screening"
    assert _arrival_code(conn, mission) is None
