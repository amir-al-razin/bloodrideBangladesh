"""Tests for tester feedback features:
- 0008: donor fresh ~200 m location (6-hour TTL)
- 0009: campus charity fund & append-only ledger
- 0010: optional ride mode (self-travel vs escorted)
- 0011: automated slip verification (perceptual dHash, BMDC registry, doctor/date dedup)
"""
import psycopg
import pytest

from test_counter import staff_of
from test_db_rules import demo_donor, new_request


# ---------------------------------------------------------------
# 0008: Donor fresh ~200 m location with 6-hour TTL
# ---------------------------------------------------------------
def test_donor_fresh_location_rounds_to_200m_and_expires_after_6h(conn):
    d = demo_donor(conn)
    rid = new_request(conn)
    hosp = conn.execute(
        "SELECT ST_Y(h.location::geometry) AS lat, ST_X(h.location::geometry) AS lng "
        "FROM blood_request r JOIN hospital h USING (hospital_id) WHERE r.request_id = %s",
        (rid,),
    ).fetchone()

    # Move donor's home 45 km away (outside 5 km ring)
    conn.execute(
        "UPDATE donor SET home_location = ST_SetSRID(ST_MakePoint(90.80, 24.10), 4326)::geography, "
        "current_location = NULL, current_location_at = NULL WHERE user_id = %s",
        (d,),
    )
    before = {r["donor_id"] for r in conn.execute("SELECT donor_id FROM donors_in_ring(%s, 5)", (rid,))}
    assert d not in before

    # Update fresh current location right near the hospital -> rounded to 0.002 deg (~200 m)
    raw_lat = hosp["lat"] + 0.00137
    raw_lng = hosp["lng"] + 0.00089
    res = conn.execute(
        "CALL update_donor_current_location(%s, %s, %s, NULL, NULL)", (d, raw_lat, raw_lng)
    ).fetchone()
    assert abs(res["p_rounded_lat"] - round(raw_lat / 0.002) * 0.002) < 1e-9
    assert abs(res["p_rounded_lng"] - round(raw_lng / 0.002) * 0.002) < 1e-9

    # Within 6 hours: donor is found in 5 km ring
    fresh = {r["donor_id"] for r in conn.execute("SELECT donor_id FROM donors_in_ring(%s, 5)", (rid,))}
    assert d in fresh

    # Past 6 hours: falls back to home_location (45 km away -> not in 5 km ring)
    conn.execute(
        "UPDATE donor SET current_location_at = now() - interval '7 hours' WHERE user_id = %s", (d,)
    )
    stale = {r["donor_id"] for r in conn.execute("SELECT donor_id FROM donors_in_ring(%s, 5)", (rid,))}
    assert d not in stale


# ---------------------------------------------------------------
# 0009: Campus charity fund & append-only ledger
# ---------------------------------------------------------------
def test_charity_fund_contribute_sponsor_and_immutable_ledger(conn):
    admin = conn.execute("SELECT user_id FROM app_user WHERE account_type = 'admin' LIMIT 1").fetchone()["user_id"]
    fund = conn.execute("SELECT fund_id, balance_bdt FROM charity_fund LIMIT 1").fetchone()
    fid, start_bal = fund["fund_id"], fund["balance_bdt"]

    c = conn.execute(
        "CALL contribute_charity_fund(%s, 1000, %s, 'Campus blood drive', NULL)", (fid, admin)
    ).fetchone()
    assert c["p_new_balance"] == start_bal + 1000

    # Create a mission and sponsor its fare
    rid = new_request(conn)
    d = demo_donor(conn)
    conn.execute(
        "INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 2.0)",
        (rid, d),
    )
    mission = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, d)).fetchone()["p_mission_id"]
    conn.execute("UPDATE blood_request SET needs_fare_help = true WHERE request_id = %s", (rid,))

    sp = conn.execute("CALL sponsor_mission_fare(%s, %s, %s, NULL, NULL)", (mission, fid, admin)).fetchone()
    assert sp["p_amount_bdt"] > 0
    assert sp["p_new_balance"] == start_bal + 1000 - sp["p_amount_bdt"]
    mrow = conn.execute("SELECT fare_payer, subsidy_fund_id FROM mission WHERE mission_id = %s", (mission,)).fetchone()
    assert (mrow["fare_payer"], mrow["subsidy_fund_id"]) == ("charity_fund", fid)

    # Double sponsorship refused (BR042)
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL sponsor_mission_fare(%s, %s, %s, NULL, NULL)", (mission, fid, admin))
    assert exc.value.sqlstate == "BR042"

    # Ledger is append-only (BR040)
    entry_id = conn.execute("SELECT entry_id FROM charity_ledger LIMIT 1").fetchone()["entry_id"]
    with pytest.raises(psycopg.Error) as exc2:
        with conn.transaction():
            conn.execute("DELETE FROM charity_ledger WHERE entry_id = %s", (entry_id,))
    assert exc2.value.sqlstate == "BR040"


# ---------------------------------------------------------------
# 0010: Optional ride mode (self-travel default vs escorted)
# ---------------------------------------------------------------
def test_self_travel_donor_gets_arrival_code_and_checks_in_without_rider(conn):
    rid = new_request(conn)
    d = demo_donor(conn)
    conn.execute(
        "INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 1.5)",
        (rid, d),
    )
    mission = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, d)).fetchone()["p_mission_id"]
    pref = conn.execute(
        "CALL set_mission_ride_preference(%s, %s, false, NULL)", (mission, d)
    ).fetchone()
    code = pref["p_arrival_code"]
    assert code is not None and len(code.strip()) == 4

    mrow = conn.execute(
        "SELECT travel_mode, ride_requested, status FROM mission WHERE mission_id = %s", (mission,)
    ).fetchone()
    assert (mrow["travel_mode"], mrow["ride_requested"], mrow["status"]) == ("self", False, "reserved")

    # Staff can check the self-travel donor in directly from 'reserved' -> 'at_hospital'
    out = conn.execute(
        "CALL arrival_at_counter(%s, %s, %s, NULL)", (mission, staff_of(conn), code)
    ).fetchone()
    assert out["p_status"] == "at_hospital"


# ---------------------------------------------------------------
# 0011: Automated slip verification (dHash, BMDC registry, dedup)
# ---------------------------------------------------------------
def _submit_slip(conn, image_hash: str) -> int:
    row = conn.execute(
        "CALL submit_request(1, 'Test Patient', '01699999999', 'AB-', 1, 'urgent', "
        "now() + interval '1 day', 'test.png', %s)",
        (image_hash,),
    ).fetchone()
    return conn.execute(
        "SELECT slip_id FROM blood_request WHERE request_id = %s", (row["p_request_id"],)
    ).fetchone()["slip_id"]


def test_automated_slip_verification_flags_near_duplicate_unknown_doctor_and_dedup(conn):
    today_str = conn.execute("SELECT to_char(current_date, 'DD/MM/YYYY') AS d").fetchone()["d"]

    # 1. Valid slip with known BMDC doctor X-90001 and unique dHash -> auto_verified + doctor_verified
    slip1 = _submit_slip(conn, "hash-auto-1")
    good_text = f"Dhaka Medical College Hospital\nBlood group: AB-\nDate: {today_str}\nBMDC Reg No: X-90001"
    r1 = conn.execute(
        "SELECT * FROM verify_slip_automated(%s, %s, %s)", (slip1, good_text, "a5a5a5a5a5a5a5a5")
    ).fetchone()
    assert r1["check_status"] == "auto_verified"
    assert r1["doctor_verified"] is True
    assert r1["near_duplicate_of"] is None
    assert r1["dedup_conflict_of"] is None

    # 2. Second slip with 1-bit different dHash + same doctor/date/hospital/group -> flags BOTH near-dup & dedup
    slip2 = _submit_slip(conn, "hash-auto-2")
    r2 = conn.execute(
        "SELECT * FROM verify_slip_automated(%s, %s, %s)", (slip2, good_text, "a5a5a5a5a5a5a5a4")
    ).fetchone()
    assert r2["check_status"] == "needs_review"
    assert r2["near_duplicate_of"] == slip1
    assert r2["dedup_conflict_of"] == slip1
    assert "near_duplicate_image" in r2["failed_checks"]
    assert "duplicate_doctor_date_slip" in r2["failed_checks"]

    # 3. Slip with unknown BMDC doctor -> flags unknown_bmdc_doctor
    slip3 = _submit_slip(conn, "hash-auto-3")
    unknown_doc_text = f"Dhaka Medical College Hospital\nBlood group: AB-\nDate: {today_str}\nBMDC Reg No: Z-99999"
    r3 = conn.execute(
        "SELECT * FROM verify_slip_automated(%s, %s, %s)", (slip3, unknown_doc_text, "0000ffff0000ffff")
    ).fetchone()
    assert r3["check_status"] == "needs_review"
    assert r3["doctor_verified"] is False
    assert "unknown_bmdc_doctor" in r3["failed_checks"]


# ---------------------------------------------------------------
# 0012: Donor pickup location consent (hidden before accept & after pickup)
# ---------------------------------------------------------------
def test_donor_pickup_location_consent_stores_before_pickup_and_refuses_after(conn):
    rid = new_request(conn)
    d = demo_donor(conn)
    conn.execute(
        "INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 2.0)",
        (rid, d),
    )
    mission = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, d)).fetchone()["p_mission_id"]

    # Before consent: pickup_consent_at is NULL
    row0 = conn.execute("SELECT pickup_consent_at, pickup_location FROM mission WHERE mission_id = %s", (mission,)).fetchone()
    assert row0["pickup_consent_at"] is None and row0["pickup_location"] is None

    # Donor consents and shares pickup point
    conn.execute("CALL share_pickup_location(%s, %s, 23.7350, 90.3920)", (mission, d))
    row1 = conn.execute(
        "SELECT pickup_consent_at, round(ST_Y(pickup_location::geometry)::numeric, 4) AS lat, "
        "round(ST_X(pickup_location::geometry)::numeric, 4) AS lng FROM mission WHERE mission_id = %s",
        (mission,),
    ).fetchone()
    assert row1["pickup_consent_at"] is not None
    assert (float(row1["lat"]), float(row1["lng"])) == (23.7350, 90.3920)

    # Once picked up, sharing/overwriting pickup location is refused (BR031)
    conn.execute("UPDATE mission SET pickup_at = now() WHERE mission_id = %s", (mission,))
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL share_pickup_location(%s, %s, 23.7400, 90.3950)", (mission, d))
    assert exc.value.sqlstate == "BR031"


# ---------------------------------------------------------------
# 0013: Pluggable ride payments (sandbox checkout -> webhook -> paid)
# ---------------------------------------------------------------
def test_ride_payment_init_confirm_and_prevent_double_pay(conn):
    rid = new_request(conn)
    d = demo_donor(conn)
    conn.execute(
        "INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 2.0)",
        (rid, d),
    )
    mission = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, d)).fetchone()["p_mission_id"]

    init = conn.execute(
        "CALL init_ride_payment(%s, 'sandbox', 'bkash', 'BR-TEST-001', NULL, NULL)", (mission,)
    ).fetchone()
    assert init["p_payment_id"] is not None
    assert init["p_amount_bdt"] > 0

    conf = conn.execute(
        "CALL confirm_ride_payment('BR-TEST-001', 'BKX998877', 'paid', NULL)"
    ).fetchone()
    assert conf["p_mission_id"] == mission

    row = conn.execute(
        "SELECT status, trx_id, paid_at FROM ride_payment WHERE mission_id = %s", (mission,)
    ).fetchone()
    assert row["status"] == "paid"
    assert row["trx_id"] == "BKX998877"
    assert row["paid_at"] is not None

    # Attempting to re-init payment on an already-paid mission is refused (BR044)
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL init_ride_payment(%s, 'sandbox', 'card', 'BR-TEST-002', NULL, NULL)", (mission,))
    assert exc.value.sqlstate == "BR044"
