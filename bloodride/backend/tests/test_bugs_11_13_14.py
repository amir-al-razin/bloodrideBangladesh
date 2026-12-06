"""Tests for Bugs 13 (backup promotion), 14 (request expiry), and 11 (stale counter sweep)."""
import psycopg
import pytest

from test_counter import at_the_counter
from test_db_rules import new_request


def _pick_eligible_donors(conn, rid: int, count: int) -> list[int]:
    rows = conn.execute(
        "SELECT donor_id FROM donors_in_ring(%s, 35) LIMIT %s", (rid, count)
    ).fetchall()
    assert len(rows) >= count, f"need {count} eligible donors, got {len(rows)}"
    ids = [r["donor_id"] for r in rows]
    for did in ids:
        conn.execute(
            "INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 2.0)",
            (rid, did),
        )
    return ids


# ---------------------------------------------------------------
# Bug 13: promote a backup donor when the accepted donor drops out
# ---------------------------------------------------------------
def test_donor_cancel_promotes_earliest_eligible_backup(conn):
    rid = new_request(conn)
    d1, d2, d3 = _pick_eligible_donors(conn, rid, 3)

    r1 = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, d1)).fetchone()
    r2 = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, d2)).fetchone()
    r3 = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, d3)).fetchone()
    assert r1["p_result"] == "accepted"
    assert r2["p_result"] == "backup"
    assert r3["p_result"] == "backup"

    # Inside one pytest transaction now() is constant; make d2 explicitly earlier than d3.
    conn.execute("UPDATE donor_alert SET responded_at = now() - interval '1 minute' WHERE request_id = %s AND donor_id = %s", (rid, d2))

    out = conn.execute("CALL donor_cancel_mission(%s, %s, NULL, NULL)", (rid, d1)).fetchone()
    assert out["p_promoted_donor_id"] == d2
    assert out["p_promoted_mission_id"] is not None

    m1 = conn.execute("SELECT status FROM mission WHERE mission_id = %s", (r1["p_mission_id"],)).fetchone()
    m2 = conn.execute("SELECT status, donor_id FROM mission WHERE mission_id = %s", (out["p_promoted_mission_id"],)).fetchone()
    a1 = conn.execute("SELECT response FROM donor_alert WHERE request_id = %s AND donor_id = %s", (rid, d1)).fetchone()
    a2 = conn.execute("SELECT response FROM donor_alert WHERE request_id = %s AND donor_id = %s", (rid, d2)).fetchone()
    req = conn.execute("SELECT status FROM blood_request WHERE request_id = %s", (rid,)).fetchone()

    assert m1["status"] == "cancelled"
    assert (m2["donor_id"], m2["status"]) == (d2, "reserved")
    assert a1["response"] == "declined"
    assert a2["response"] == "accepted"
    assert req["status"] == "filled"


def test_donor_cancel_skips_ineligible_backup_and_promotes_next(conn):
    rid = new_request(conn)
    d1, d2, d3 = _pick_eligible_donors(conn, rid, 3)

    conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, d1))
    conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, d2))
    conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, d3))

    # First backup pauses availability before d1 drops out
    conn.execute("UPDATE donor SET is_available = false WHERE user_id = %s", (d2,))

    out = conn.execute("CALL donor_cancel_mission(%s, %s, NULL, NULL)", (rid, d1)).fetchone()
    assert out["p_promoted_donor_id"] == d3


def test_donor_cancel_without_backups_reopens_request_to_searching(conn):
    rid = new_request(conn)
    (d1,) = _pick_eligible_donors(conn, rid, 1)
    conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, d1))

    out = conn.execute("CALL donor_cancel_mission(%s, %s, NULL, NULL)", (rid, d1)).fetchone()
    assert out["p_promoted_donor_id"] is None
    assert out["p_promoted_mission_id"] is None
    req = conn.execute("SELECT status FROM blood_request WHERE request_id = %s", (rid,)).fetchone()
    assert req["status"] == "searching"


def test_donor_cannot_cancel_once_at_hospital(conn):
    mission, _, _, _, donor = at_the_counter(conn)
    rid = conn.execute("SELECT request_id FROM mission WHERE mission_id = %s", (mission,)).fetchone()["request_id"]
    with pytest.raises(psycopg.Error) as exc:
        conn.execute("CALL donor_cancel_mission(%s, %s, NULL, NULL)", (rid, donor))
    assert exc.value.sqlstate == "BR031"


# ---------------------------------------------------------------
# Bug 14: expire unfilled requests past needed_by + grace
# ---------------------------------------------------------------
def test_unfilled_request_expires_and_leaves_staff_queue(conn):
    rid = new_request(conn, approve=False)
    # Not yet past needed_by
    assert rid not in [r["request_id"] for r in conn.execute("SELECT request_id FROM expire_stale_requests(2)")]

    conn.execute("UPDATE blood_request SET needed_by = now() - interval '3 hours' WHERE request_id = %s", (rid,))
    expired = [r["request_id"] for r in conn.execute("SELECT request_id FROM expire_stale_requests(2)")]
    assert rid in expired

    req = conn.execute("SELECT status FROM blood_request WHERE request_id = %s", (rid,)).fetchone()
    assert req["status"] == "expired"
    in_queue = conn.execute("SELECT 1 FROM v_slip_review_queue WHERE request_id = %s", (rid,)).fetchone()
    assert in_queue is None


def test_expired_request_refuses_accept(conn):
    rid = new_request(conn)
    (d1,) = _pick_eligible_donors(conn, rid, 1)
    conn.execute("UPDATE blood_request SET needed_by = now() - interval '3 hours' WHERE request_id = %s", (rid,))
    conn.execute("SELECT * FROM expire_stale_requests(2)")

    with pytest.raises(psycopg.Error) as exc:
        conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, d1))
    assert exc.value.sqlstate == "BR006"


def test_request_with_active_mission_does_not_expire(conn):
    mission, _, _, _, _ = at_the_counter(conn)
    rid = conn.execute("SELECT request_id FROM mission WHERE mission_id = %s", (mission,)).fetchone()["request_id"]
    conn.execute("UPDATE blood_request SET status = 'searching', needed_by = now() - interval '5 hours' WHERE request_id = %s", (rid,))
    expired = [r["request_id"] for r in conn.execute("SELECT request_id FROM expire_stale_requests(2)")]
    assert rid not in expired


# ---------------------------------------------------------------
# Bug 11: sweep stale missions left at the counter
# ---------------------------------------------------------------
def test_sweep_stale_missions_cancels_old_and_keeps_fresh(conn):
    mission, _, _, _, _ = at_the_counter(conn)
    rid = conn.execute("SELECT request_id FROM mission WHERE mission_id = %s", (mission,)).fetchone()["request_id"]
    hospital_id = conn.execute("SELECT hospital_id FROM blood_request WHERE request_id = %s", (rid,)).fetchone()["hospital_id"]

    # Fresh mission is not swept
    assert conn.execute("SELECT * FROM sweep_stale_missions(%s, 6)", (hospital_id,)).fetchall() == []

    # Age the mission and its events past 6 hours
    conn.execute(
        "UPDATE mission SET created_at = now() - interval '8 hours', pickup_at = now() - interval '7 hours' WHERE mission_id = %s",
        (mission,),
    )
    conn.execute("UPDATE mission_event SET changed_at = now() - interval '7 hours' WHERE mission_id = %s", (mission,))

    # Another hospital's sweep does not touch it
    other_hospital = conn.execute("SELECT hospital_id FROM hospital WHERE hospital_id <> %s LIMIT 1", (hospital_id,)).fetchone()["hospital_id"]
    assert conn.execute("SELECT * FROM sweep_stale_missions(%s, 6)", (other_hospital,)).fetchall() == []

    # Own hospital's sweep closes it and clears arrival_code (trigger 0004)
    swept = conn.execute("SELECT mission_id FROM sweep_stale_missions(%s, 6)", (hospital_id,)).fetchall()
    assert [r["mission_id"] for r in swept] == [mission]
    row = conn.execute("SELECT status, arrival_code FROM mission WHERE mission_id = %s", (mission,)).fetchone()
    assert (row["status"], row["arrival_code"]) == ("cancelled", None)
