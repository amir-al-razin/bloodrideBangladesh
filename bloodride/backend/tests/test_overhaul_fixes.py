"""Comprehensive tests for Wave 1A overhaul:
- 0014: UMCH pilot seed, OCR slip format (Emp. ID, UHID, component, 0+ve, dates),
        blood_bank_stock & fulfill_from_stock, thalassemia cohorts
- 0015: crypto PINs, 5-attempt code lockout (BR039), GPS geofencing (BR046),
        immutable split-leg rider payouts (BR040), ops ride vouchers,
        circle proof & cryptographic invites, first-name masking & phone filter (BR045),
        female 120-day cooldown, permanent/temp deferrals, backup promotion on outcome,
        hospital-scoped expiry, GPS-aware rider_candidates, v_ops_attention extensions
- FastAPI: LiveBoardBroadcaster, OSRM origin offset, route cloaking, rate limits,
           zero-PII standby flag, staff/ops/leader/donor/rider/track route contracts
"""
import asyncio
import json
import sys
import uuid
from datetime import timedelta

import psycopg
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

import conftest
from app import db, events, main
from app.route import coarse_origin, haversine_metres, privacy_origin
from app.routes import alerts, donors, leader, ops, requests as req_routes, rider, staff, track
from test_counter import a_mission_ready, at_the_counter, staff_of
from test_db_rules import db_today, demo_donor, new_request, slip_of
from test_phase1 import a_community, a_donor, a_request, a_rider, an_invite


def _run(coro):
    if sys.platform == "win32":
        return asyncio.run(coro, loop_factory=asyncio.SelectorEventLoop)
    return asyncio.run(coro)


async def _with_pool(coro_fn):
    pool = AsyncConnectionPool(
        conftest.DB, min_size=1, max_size=4, open=False, kwargs={"row_factory": dict_row}
    )
    prev = db.pool
    db.pool = pool
    await pool.open()
    try:
        return await coro_fn()
    finally:
        await pool.close()
        db.pool = prev


# ----------------------------------------------------------------------
# 1. UMCH pilot seed & OCR slip verification (0014)
# ----------------------------------------------------------------------
def test_umch_pilot_seed_present(conn):
    umch = conn.execute(
        "SELECT hospital_id FROM hospital WHERE name = 'United Medical College Hospital'"
    ).fetchone()
    assert umch is not None
    hid = umch["hospital_id"]

    staff_row = conn.execute(
        """SELECT u.phone, hs.hospital_id FROM app_user u
             JOIN hospital_staff hs USING (user_id)
            WHERE u.phone = '01500000004'"""
    ).fetchone()
    assert staff_row is not None and staff_row["hospital_id"] == hid

    comm = conn.execute(
        "SELECT community_id, join_policy FROM community WHERE name = 'United City (UMC & UIU)'"
    ).fetchone()
    assert comm is not None and comm["join_policy"] == "invite"

    donors_n = conn.execute(
        "SELECT count(*) AS n FROM app_user u JOIN donor d USING (user_id) WHERE u.community_id = %s",
        (comm["community_id"],),
    ).fetchone()["n"]
    assert donors_n >= 40

    riders = conn.execute(
        """SELECT u.phone, r.on_duty FROM app_user u JOIN rider r USING (user_id)
            WHERE u.phone IN ('01900000004', '01900000005') ORDER BY u.phone"""
    ).fetchall()
    assert [(r["phone"], r["on_duty"]) for r in riders] == [("01900000004", True), ("01900000005", True)]

    doc = conn.execute(
        "SELECT bmdc_reg_no, emp_id, hospital_id FROM known_doctor WHERE emp_id = '6158' AND hospital_id = %s",
        (hid,),
    ).fetchone()
    assert doc is not None and doc["bmdc_reg_no"] == "UMCH-6158"

    dmch_doc = conn.execute(
        "SELECT hospital_id FROM known_doctor WHERE bmdc_reg_no = 'A-12345'"
    ).fetchone()
    assert dmch_doc["hospital_id"] == 1

    stock = conn.execute(
        "SELECT units_available FROM blood_bank_stock WHERE hospital_id = %s AND component = 'plt_apheresis' AND blood_group = 'O+'",
        (hid,),
    ).fetchone()
    assert stock is not None and stock["units_available"] >= 1


def test_umch_ocr_slip_handles_emp_id_uhid_component_zero_o_and_short_dates(conn):
    umch_id = conn.execute(
        "SELECT hospital_id FROM hospital WHERE name = 'United Medical College Hospital'"
    ).fetchone()["hospital_id"]
    today = db_today(conn)
    short_date = today.strftime("%-d.%m.%y") if sys.platform != "win32" else today.strftime("%d.%m.%y")

    row = conn.execute(
        "CALL submit_request(%s, 'Raiyan Parent', '01688881111', 'O+', 1, 'scheduled', "
        "now() + interval '1 day', 'umch.jpg', %s)",
        (umch_id, "umch-" + uuid.uuid4().hex),
    ).fetchone()
    sid = slip_of(conn, row["p_request_id"])

    ocr_text = (
        f"United Medical College Hospital\n"
        f"UHID : 1000029174\n"
        f"Component: Plt Apheresis\n"
        f"6. Patient blood group, if known 0 +ve (documented)\n"
        f"Doctor: Dr Shuchi  Emp. ID: 6158  Date: {short_date}\n"
    )
    res = conn.execute(
        "SELECT * FROM verify_slip_automated(%s, %s, %s)",
        (sid, ocr_text, "f0f0f0f0f0f0f0f0"),
    ).fetchone()
    assert res["check_status"] == "auto_verified", res
    assert res["doctor_verified"] is True

    slip_row = conn.execute(
        "SELECT detected_component, patient_uhid, doctor_reg_no, issued_on FROM requisition_slip WHERE slip_id = %s",
        (sid,),
    ).fetchone()
    assert slip_row["detected_component"] == "plt_apheresis"
    assert slip_row["patient_uhid"] == "1000029174"
    assert slip_row["doctor_reg_no"] == "6158"
    assert slip_row["issued_on"] == today


def test_zero_before_plus_only_normalizes_standalone_o_blood_group(conn):
    rid = new_request(conn, group="O+", approve=False)
    sid = slip_of(conn, rid)
    today_str = db_today(conn).strftime("%d-%b-%Y")
    # '10+' must NOT be rewritten to '1O+'
    text = f"Dhaka Medical College Hospital\nUnits: 10+\nDate: {today_str}\nBMDC Reg No: A-12345"
    res = conn.execute("SELECT * FROM auto_check_slip(%s, %s)", (sid, text)).fetchone()
    assert "blood_group" in res["failed_checks"]
    assert "date" not in res["failed_checks"]


# ----------------------------------------------------------------------
# 2. Blood bank stock & fulfill_from_stock (0014)
# ----------------------------------------------------------------------
def test_fulfill_from_stock_decrements_and_spawns_replacement(conn):
    umch_id = conn.execute(
        "SELECT hospital_id FROM hospital WHERE name = 'United Medical College Hospital'"
    ).fetchone()["hospital_id"]
    umch_staff = staff_of(conn, umch_id)

    conn.execute(
        """INSERT INTO blood_bank_stock (hospital_id, component, blood_group, units_available, updated_by)
           VALUES (%s, 'rcc', 'O+', 3, %s)
           ON CONFLICT (hospital_id, component, blood_group) DO UPDATE SET units_available = 3""",
        (umch_id, umch_staff),
    )
    req = conn.execute(
        "CALL submit_request(%s, 'Stock Patient', '01677770001', 'O+', 2, 'urgent', "
        "now() + interval '1 day', 'stock.jpg', %s)",
        (umch_id, "stock-" + uuid.uuid4().hex),
    ).fetchone()
    rid = req["p_request_id"]
    conn.execute("UPDATE blood_request SET component = 'rcc', patient_uhid = '1000029174' WHERE request_id = %s", (rid,))

    # Staff from hospital 1 cannot fulfill UMCH stock
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL fulfill_from_stock(%s, %s, true, NULL, NULL)", (rid, staff_of(conn, 1)))
    assert exc.value.sqlstate == "BR008"

    res = conn.execute("CALL fulfill_from_stock(%s, %s, true, NULL, NULL)", (rid, umch_staff)).fetchone()
    assert res["p_remaining"] == 1
    repl_id = res["p_replacement_request_id"]
    assert repl_id is not None

    orig = conn.execute(
        "SELECT status, fulfilled_from_stock_at FROM blood_request WHERE request_id = %s", (rid,)
    ).fetchone()
    assert orig["status"] == "filled" and orig["fulfilled_from_stock_at"] is not None

    repl = conn.execute(
        "SELECT r.request_mode, r.component, r.bags_needed, s.check_status FROM blood_request r "
        "JOIN requisition_slip s USING (slip_id) WHERE r.request_id = %s",
        (repl_id,),
    ).fetchone()
    assert (repl["request_mode"], repl["component"], repl["bags_needed"], repl["check_status"]) == (
        "replacement", "rcc", 2, "verified"
    )

    # Insufficient stock raises BR047
    with pytest.raises(psycopg.Error) as exc2:
        with conn.transaction():
            conn.execute("CALL fulfill_from_stock(%s, %s, false, NULL, NULL)", (repl_id, umch_staff))
    assert exc2.value.sqlstate == "BR047"


# ----------------------------------------------------------------------
# 3. Thalassemia cohort scheduling (0014)
# ----------------------------------------------------------------------
def test_thalassemia_cohort_schedules_transfusion_and_alerts_paired_donor(conn):
    admin_id = conn.execute("SELECT user_id FROM app_user WHERE account_type = 'admin' LIMIT 1").fetchone()["user_id"]
    d1 = a_donor(conn, group="O+", metres_from_hospital=2000)
    d2 = a_donor(conn, group="O+", metres_from_hospital=3000)

    cid = conn.execute(
        """INSERT INTO thalassemia_cohort (patient_name, patient_phone, patient_uhid, hospital_id,
                                           blood_group, component, interval_days, next_due_date, created_by)
           VALUES ('Thal Child', '01677770002', '90001122', 1, 'O+', 'rcc', 21, current_date, %s)
           RETURNING cohort_id""",
        (admin_id,),
    ).fetchone()["cohort_id"]
    conn.execute("INSERT INTO thalassemia_cohort_donor (cohort_id, donor_id, slot_order) VALUES (%s, %s, 1), (%s, %s, 2)",
                 (cid, d1, cid, d2))

    res = conn.execute("CALL schedule_cohort_transfusion(%s, %s, 'cohort.png', NULL, NULL, NULL)", (cid, admin_id)).fetchone()
    assert res["p_request_id"] is not None
    assert res["p_donor_id"] == d1

    cohort = conn.execute("SELECT last_transfusion, next_due_date FROM thalassemia_cohort WHERE cohort_id = %s", (cid,)).fetchone()
    assert cohort["last_transfusion"] == db_today(conn)
    assert cohort["next_due_date"] == db_today(conn) + timedelta(days=21)


# ----------------------------------------------------------------------
# 4. Code lockout (BR039), geofence (BR046), split-leg payouts (BR040), vouchers (0015)
# ----------------------------------------------------------------------
def test_code_lockout_after_five_wrong_attempts_and_ops_attention(conn):
    rid, _ = a_request(conn)
    donor = a_donor(conn, metres_from_hospital=2000)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 2.0)",
                 (rid, donor))
    mission = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, donor)).fetchone()["p_mission_id"]
    r_id = a_rider(conn)
    codes = conn.execute("CALL accept_mission(%s, %s)", (mission, r_id)).fetchone()
    conn.execute("CALL rider_checklist(%s, %s, true, true, NULL)", (mission, r_id))

    for idx in range(1, 6):
        att = conn.execute("CALL record_failed_code_attempt(%s, NULL, NULL)", (mission,)).fetchone()
        assert att["p_attempts"] == idx
        assert att["p_locked"] is (idx == 5)

    attn = conn.execute("SELECT id FROM v_ops_attention WHERE kind = 'code_locked' AND id = %s", (mission,)).fetchall()
    assert len(attn) == 1

    # Even the real pickup code is now refused with BR039
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL confirm_pickup(%s, %s, %s, NULL)", (mission, r_id, codes["p_pickup_code"]))
    assert exc.value.sqlstate == "BR039"


def test_pickup_and_dropoff_geofence_enforced_when_rider_has_fresh_gps(conn):
    rid, _ = a_request(conn)
    donor = a_donor(conn, metres_from_hospital=2500)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 2.5)",
                 (rid, donor))
    mission = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, donor)).fetchone()["p_mission_id"]
    r_id = a_rider(conn)
    codes = conn.execute("CALL accept_mission(%s, %s)", (mission, r_id)).fetchone()
    conn.execute("CALL rider_checklist(%s, %s, true, true, NULL)", (mission, r_id))

    # Place rider 2 km away from donor home -> BR046
    conn.execute("CALL set_rider_location(%s, 23.8100, 90.4125, NULL)", (r_id,))
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL confirm_pickup(%s, %s, %s, NULL)", (mission, r_id, codes["p_pickup_code"]))
    assert exc.value.sqlstate == "BR046"

    # Move rider right to donor home -> pickup succeeds
    dloc = conn.execute(
        "SELECT ST_Y(home_location::geometry) AS lat, ST_X(home_location::geometry) AS lng FROM donor WHERE user_id = %s",
        (donor,),
    ).fetchone()
    conn.execute("CALL set_rider_location(%s, %s, %s, NULL)", (r_id, dloc["lat"], dloc["lng"]))
    conn.execute("CALL confirm_pickup(%s, %s, %s, NULL)", (mission, r_id, codes["p_pickup_code"]))

    # Arrival writes immutable Leg 1 payout
    conn.execute("CALL arrival_at_counter(%s, %s, %s, NULL)", (mission, staff_of(conn), codes["p_arrival_code"]))
    leg1 = conn.execute(
        "SELECT leg_no, kind, amount_bdt FROM payout_entry WHERE mission_id = %s", (mission,)
    ).fetchall()
    assert len(leg1) == 1 and leg1[0]["leg_no"] == 1

    # Donate + rest + unlock return
    conn.execute("CALL record_outcome(%s, %s, 'donated', NULL, NULL)", (mission, staff_of(conn)))
    conn.execute("UPDATE mission SET donated_at = now() - interval '25 minutes' WHERE mission_id = %s", (mission,))
    conn.execute("CALL unlock_return(%s, NULL, NULL, NULL)", (mission,))

    # Move rider far away again -> drop-off refuses with BR046
    conn.execute("CALL set_rider_location(%s, 23.8100, 90.4125, NULL)", (r_id,))
    with pytest.raises(psycopg.Error) as exc2:
        with conn.transaction():
            conn.execute("CALL confirm_dropoff(%s, %s, %s, NULL)", (mission, r_id, codes["p_dropoff_code"]))
    assert exc2.value.sqlstate == "BR046"

    # Move back near donor home -> drop-off completes and writes Leg 2 payout
    conn.execute("CALL set_rider_location(%s, %s, %s, NULL)", (r_id, dloc["lat"], dloc["lng"]))
    out = conn.execute("CALL confirm_dropoff(%s, %s, %s, NULL)", (mission, r_id, codes["p_dropoff_code"])).fetchone()
    assert out["p_status"] == "completed"

    legs = conn.execute(
        "SELECT leg_no, amount_bdt FROM payout_entry WHERE mission_id = %s ORDER BY leg_no", (mission,)
    ).fetchall()
    assert [l["leg_no"] for l in legs] == [1, 2]

    # Immutable payout_entry refuses UPDATE / DELETE (BR040)
    with pytest.raises(psycopg.Error) as exc3:
        with conn.transaction():
            conn.execute("UPDATE payout_entry SET amount_bdt = 9999 WHERE mission_id = %s AND leg_no = 1", (mission,))
    assert exc3.value.sqlstate == "BR040"


def test_ops_ride_voucher_caps_at_round_trip_fare(conn):
    rid, _ = a_request(conn)
    donor = a_donor(conn, metres_from_hospital=3000)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 3.0)",
                 (rid, donor))
    mission = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, donor)).fetchone()["p_mission_id"]
    admin_id = conn.execute("SELECT user_id FROM app_user WHERE account_type = 'admin' LIMIT 1").fetchone()["user_id"]

    # Pass excessive requested cap; must be clamped to round-trip quote_fare
    res = conn.execute("CALL approve_ride_voucher(%s, %s, 50000)", (mission, admin_id)).fetchone()
    assert res["p_max_bdt"] < 5000

    mrow = conn.execute(
        "SELECT voucher_approved_at, voucher_max_bdt, car_booked_at FROM mission WHERE mission_id = %s",
        (mission,),
    ).fetchone()
    assert mrow["voucher_approved_at"] is not None
    assert mrow["voucher_max_bdt"] == res["p_max_bdt"]
    assert mrow["car_booked_at"] is not None


# ----------------------------------------------------------------------
# 5. Circle invites, phone blocking in chat, route cloaking, deferrals, cooldowns (0015)
# ----------------------------------------------------------------------
def test_cryptographic_invite_and_open_circle_signup(conn):
    circle = a_community(conn, kind="club")
    admin_id = conn.execute("SELECT user_id FROM app_user WHERE account_type = 'admin' LIMIT 1").fetchone()["user_id"]

    inv = conn.execute("CALL create_community_invite(%s, %s, 'member', 2, 10, NULL)", (admin_id, circle)).fetchone()
    code = inv["p_code"]
    assert code.startswith("BR-") and len(code) == 11

    phone = "0165" + str(uuid.uuid4().int)[:7]
    uid = conn.execute(
        "CALL register_donor('Invited User', %s, 'secret1', 'O+', 23.73, 90.39, NULL, %s, NULL)",
        (phone, code),
    ).fetchone()["p_user_id"]
    mem = conn.execute(
        "SELECT proven_by FROM community_member WHERE community_id = %s AND user_id = %s", (circle, uid)
    ).fetchone()
    assert mem is not None and mem["proven_by"] == "invite_code"

    # Open circle (Dhanmondi) allows direct join without invite code
    open_cid = conn.execute("SELECT community_id FROM community WHERE join_policy = 'open' LIMIT 1").fetchone()["community_id"]
    phone2 = "0165" + str(uuid.uuid4().int)[:7]
    uid2 = conn.execute(
        "CALL register_donor('Open User', %s, 'secret1', 'B+', 23.74, 90.37, %s, NULL, NULL)",
        (phone2, open_cid),
    ).fetchone()["p_user_id"]
    mem2 = conn.execute(
        "SELECT proven_by FROM community_member WHERE community_id = %s AND user_id = %s", (open_cid, uid2)
    ).fetchone()
    assert mem2 is not None and mem2["proven_by"] == "leader"


def test_chat_blocks_phone_numbers_and_masks_sender_to_first_name(conn):
    rid, donor, _ = None, None, None
    rid, _ = a_request(conn)
    donor = a_donor(conn)
    conn.execute("UPDATE app_user SET full_name = 'Sadia Rahman' WHERE user_id = %s", (donor,))
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 1.0)",
                 (rid, donor))
    conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, donor))

    for bad_msg in ("Call me 01712345678", "+880 1812-345678 please", "Reach me on 98765432"):
        with pytest.raises(psycopg.Error) as exc:
            with conn.transaction():
                conn.execute("CALL send_message(%s, %s, %s)", (rid, donor, bad_msg))
        assert exc.value.sqlstate == "BR045"

    conn.execute("CALL send_message(%s, %s, 'Heading to the counter now')", (rid, donor))
    msg = conn.execute("SELECT full_name FROM v_request_messages WHERE request_id = %s", (rid,)).fetchone()
    assert msg["full_name"] == "Sadia"


def test_female_120_day_cooldown_and_cannot_accept_promotes_backup(conn):
    # Female 120-day cooldown vs male 90-day
    female = a_donor(conn, group="AB-")
    conn.execute("UPDATE donor SET sex = 'female' WHERE user_id = %s", (female,))
    conn.execute("INSERT INTO donation (donor_id, donated_on, source) VALUES (%s, current_date, 'self_reported')", (female,))
    nxt = conn.execute("SELECT next_eligible_date FROM donor WHERE user_id = %s", (female,)).fetchone()["next_eligible_date"]
    assert nxt == db_today(conn) + timedelta(days=120)

    # Screening outcome 'cannot_accept' writes permanent 'cannot' and promotes backup donor
    rid, _ = a_request(conn)
    d1 = a_donor(conn, group="AB-", metres_from_hospital=1500)
    d2 = a_donor(conn, group="AB-", metres_from_hospital=2500)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 1.5), (%s, %s, 1, 2.5)",
                 (rid, d1, rid, d2))
    m1 = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, d1)).fetchone()["p_mission_id"]
    b_res = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, d2)).fetchone()
    assert b_res["p_result"] == "backup"

    # Self-travel check-in at counter -> cannot_accept
    pref = conn.execute("CALL set_mission_ride_preference(%s, %s, false, NULL)", (m1, d1)).fetchone()
    conn.execute("CALL arrival_at_counter(%s, %s, %s, NULL)", (m1, staff_of(conn), pref["p_arrival_code"]))
    conn.execute("CALL record_outcome(%s, %s, 'cannot_accept', NULL, NULL)", (m1, staff_of(conn)))

    hv = conn.execute("SELECT verdict FROM health_verdict WHERE donor_id = %s", (d1,)).fetchone()
    assert hv["verdict"] == "cannot"

    promoted = conn.execute("SELECT mission_id, status, arrival_code FROM mission WHERE request_id = %s AND donor_id = %s",
                            (rid, d2)).fetchone()
    assert promoted is not None and promoted["status"] == "reserved" and promoted["arrival_code"] is not None


def test_dhaka_health_questions_and_temp_deferral(conn):
    qkeys = {r["q_key"] for r in conn.execute("SELECT q_key FROM health_question WHERE active")}
    assert {"underweight_50kg", "fever_2w", "low_hb_anemia_history"} <= qkeys
    assert "recent_antibiotics_14d" not in qkeys

    mission, _, _, _, donor = at_the_counter(conn)
    conn.execute("CALL record_outcome(%s, %s, 'not_today', NULL, NULL)", (mission, staff_of(conn)))
    conn.execute("CALL record_temp_deferral(%s, %s, 14)", (mission, staff_of(conn)))
    hv = conn.execute("SELECT verdict, wait_until FROM health_verdict WHERE donor_id = %s", (donor,)).fetchone()
    assert hv["verdict"] == "wait" and hv["wait_until"] == db_today(conn) + timedelta(days=14)


def test_hospital_scoped_expire_and_gps_rider_candidates(conn):
    r1 = new_request(conn, approve=False)
    r2_row = conn.execute(
        "CALL submit_request(2, 'BMU Patient', '01677770003', 'AB-', 1, 'urgent', "
        "now() - interval '4 hours', 'bmu.jpg', %s)",
        ("bmu-" + uuid.uuid4().hex,),
    ).fetchone()
    r2 = r2_row["p_request_id"]
    conn.execute("UPDATE blood_request SET needed_by = now() - interval '4 hours' WHERE request_id = %s", (r1,))

    expired = [r["request_id"] for r in conn.execute("SELECT request_id FROM expire_stale_requests(2, 1)")]
    assert r1 in expired and r2 not in expired

    # GPS-aware rider_candidates finds a rider near donor even without matching circle
    rid, _ = a_request(conn)
    donor = a_donor(conn, metres_from_hospital=1000)
    conn.execute("INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 1.0)",
                 (rid, donor))
    mission = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, donor)).fetchone()["p_mission_id"]

    gps_rider = a_rider(conn)
    dloc = conn.execute(
        "SELECT ST_Y(home_location::geometry) AS lat, ST_X(home_location::geometry) AS lng FROM donor WHERE user_id = %s",
        (donor,),
    ).fetchone()
    conn.execute(
        "UPDATE rider SET last_location = ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, location_at = now() WHERE user_id = %s",
        (dloc["lng"], dloc["lat"], gps_rider),
    )
    cands = [c["rider_id"] for c in conn.execute("SELECT rider_id FROM rider_candidates(%s, 5)", (mission,))]
    assert gps_rider in cands


# ----------------------------------------------------------------------
# 6. FastAPI routes, privacy cloaking, OSRM offset, broadcaster, rate limit
# ----------------------------------------------------------------------
def test_osrm_origin_offset_and_route_cloaking():
    d_lat, d_lng = 23.7300, 90.3900
    h_lat, h_lng = 23.7550, 90.4100
    c_lat, c_lng = coarse_origin(d_lat, d_lng)
    assert (c_lat, c_lng) == (23.73, 90.39)
    p_lat, p_lng = privacy_origin(23.7345, 90.3945)
    assert abs(p_lat - 23.7345) <= 0.01 and abs(p_lng - 90.3945) <= 0.01

    route = {
        "type": "LineString",
        "coordinates": [
            [d_lng, d_lat],
            [d_lng + 0.001, d_lat + 0.001],  # ~150 m from home (must be stripped)
            [90.4000, 23.7420],              # ~1.6 km from home (kept)
            [h_lng, h_lat],                  # hospital (kept)
        ],
    }
    cloaked = track._cloak_route(route, 42, d_lat, d_lng)
    assert cloaked is not None
    for pt in cloaked["coordinates"]:
        assert haversine_metres(pt[1], pt[0], d_lat, d_lng) >= 250.0


def test_broadcaster_fanout_and_client_cap():
    async def scenario():
        b = events.LiveBoardBroadcaster(max_clients=2, queue_size=4)
        q1 = b.subscribe("101")
        q2 = b.subscribe("101")
        with pytest.raises(HTTPException) as exc:
            b.subscribe("101")
        assert exc.value.status_code == 503
        b.publish("101")
        assert q1.get_nowait() == "101"
        assert q2.get_nowait() == "101"
        b.unsubscribe("101", q1)
        b.unsubscribe("101", q2)
        assert b.client_count == 0
        await b.stop()

    _run(scenario())


def test_http_routes_lockout_chat_block_ops_verify_and_request_guards():
    async def scenario():
        # 1. Create a request, approve via ops /verify (verifier_role = 'ops_duty'),
        #    alert a donor, accept, rider accept, and test 5-attempt lockout on /pickup.
        async with db.pool.connection() as conn:
            admin_id = (await (await conn.execute(
                "SELECT user_id FROM app_user WHERE account_type = 'admin' LIMIT 1"
            )).fetchone())["user_id"]
            tag = uuid.uuid4().hex
            phone = "0166" + str(uuid.uuid4().int)[:7]
            req = await (await conn.execute(
                "CALL submit_request(1, 'Ops Verify Patient', %s, 'AB-', 1, 'urgent', "
                "now() + interval '1 day', 'ops.png', %s, 1, NULL)",
                (phone, tag),
            )).fetchone()
            rid = req["p_request_id"]
            token = req["p_token"]
            # Bug 17 fix: picking community_id without family code must NOT auto-verify
            cv = (await (await conn.execute(
                "SELECT community_verified FROM blood_request WHERE request_id = %s", (rid,)
            )).fetchone())["community_verified"]
            assert cv is False

        admin_u = {"user_id": admin_id, "account_type": "admin", "full_name": "Admin"}
        vres = await ops.ops_verify_request(rid, ops.VerifyRequestBody(approve=True), user=admin_u)
        assert vres["verifier_role"] == "ops_duty"

        async with db.pool.connection() as conn:
            vr = (await (await conn.execute(
                "SELECT s.verifier_role FROM blood_request r JOIN requisition_slip s USING (slip_id) "
                "WHERE r.request_id = %s", (rid,)
            )).fetchone())["verifier_role"]
            assert vr == "ops_duty"

            # Alert & accept with a fresh AB- donor
            d_phone = "0167" + str(uuid.uuid4().int)[:7]
            d_id = (await (await conn.execute(
                "INSERT INTO app_user (full_name, phone, password_hash, account_type) "
                "VALUES ('HTTP Donor', %s, crypt('x', gen_salt('bf')), 'member') RETURNING user_id",
                (d_phone,),
            )).fetchone())["user_id"]
            await conn.execute(
                "INSERT INTO donor (user_id, blood_group, home_location) "
                "SELECT %s, 'AB-', ST_Project(location::geography, 2000, radians(45))::geography "
                "FROM hospital WHERE hospital_id = 1", (d_id,),
            )
            await conn.execute(
                "INSERT INTO health_verdict (donor_id, verdict, valid_until) VALUES (%s, 'can_donate', current_date + 90)",
                (d_id,),
            )
            await conn.execute(
                "INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 2.0) "
                "ON CONFLICT DO NOTHING",
                (rid, d_id),
            )
            m_id = (await (await conn.execute(
                "CALL accept_request(%s, %s, NULL, NULL)", (rid, d_id)
            )).fetchone())["p_mission_id"]

            r_phone = "0192" + str(uuid.uuid4().int)[:7]
            r_id = (await (await conn.execute(
                "INSERT INTO app_user (full_name, phone, password_hash, account_type) "
                "VALUES ('HTTP Rider', %s, crypt('x', gen_salt('bf')), 'member') RETURNING user_id",
                (r_phone,),
            )).fetchone())["user_id"]
            await conn.execute(
                "INSERT INTO rider (user_id, licence_no, plate_no, on_duty) VALUES (%s, %s, %s, true)",
                (r_id, "DL-" + tag[:8], "HA-" + tag[:8]),
            )
            await conn.execute("CALL accept_mission(%s, %s)", (m_id, r_id))

        # 2. Masked chat blocks phone number via HTTP 422 on both track and alerts
        with pytest.raises(HTTPException) as exc_chat1:
            await track.send_message(token, {"body": "Call 01712345678"})
        assert exc_chat1.value.status_code == 422

        with pytest.raises(HTTPException) as exc_chat2:
            await alerts.send(rid, {"body": "Call 01812345678"}, user={"user_id": d_id})
        assert exc_chat2.value.status_code == 422

        # 3. 5 wrong pickup codes via rider.pickup lock the mission (409 x4 then 423)
        r_user = {"user_id": r_id, "full_name": "HTTP Rider", "rider": {"rider_type": "volunteer", "plate_no": "X", "on_duty": True}}
        await rider.checklist(m_id, rider.Checklist(helmet=True, phone_charged=True), user=r_user)
        for attempt in range(1, 5):
            with pytest.raises(HTTPException) as exc_p:
                await rider.pickup(m_id, rider.Code(code="9999"), user=r_user)
            assert exc_p.value.status_code == 409
        with pytest.raises(HTTPException) as exc_lock:
            await rider.pickup(m_id, rider.Code(code="9999"), user=r_user)
        assert exc_lock.value.status_code == 423

        # 4. Ops voucher approval via HTTP route
        vout = await ops.approve_voucher(m_id, ops.VoucherBody(max_bdt=10000), user=admin_u)
        assert vout["approved"] is True and vout["voucher_max_bdt"] > 0

        # 5. Track snapshot masks donor first name
        snap = await track.track(token)
        assert snap["donors"][0]["donor"] == "HTTP"

    _run(_with_pool(scenario))


def test_api_end_to_end_stock_voucher_invite_and_lockout():
    tag = uuid.uuid4().hex[:8]
    created_ids = {}

    async def scenario():
        # 1. Leader creates cryptographic invite
        leader_row = None
        async with db.pool.connection() as conn:
            cur = await conn.execute("SELECT user_id, community_id FROM app_user WHERE account_type = 'leader' LIMIT 1")
            leader_row = await cur.fetchone()
        inv = await leader.create_invite({"kind": "family", "uses": 5, "days": 7}, user={
            "user_id": leader_row["user_id"], "account_type": "leader", "full_name": "Leader"
        })
        assert inv["code"].startswith("BR-")

        # 2. Staff stock list & update
        async with db.pool.connection() as conn:
            cur = await conn.execute("SELECT user_id FROM hospital_staff WHERE hospital_id = 1 LIMIT 1")
            s1 = (await cur.fetchone())["user_id"]
        staff_user = {"user_id": s1, "account_type": "staff", "hospital_id": 1, "full_name": "Staff 1"}
        stock_upd = await staff.update_stock(
            {"component": "plt_apheresis", "blood_group": "AB-", "units_available": 4}, user=staff_user
        )
        assert stock_upd["units_available"] == 4
        stock_list = await staff.list_stock(user=staff_user)
        assert any(s["component"] == "plt_apheresis" and s["blood_group"] == "AB-" for s in stock_list)

        # 3. Hosp donors endpoint returns stock summary
        hd = await req_routes.donors_near_hospital(1)
        assert "stock" in hd and isinstance(hd["stock"], list)

        # 4. Ops voucher & tele-recruit & cohorts
        async with db.pool.connection() as conn:
            cur = await conn.execute("SELECT user_id FROM app_user WHERE account_type = 'admin' LIMIT 1")
            admin_id = (await cur.fetchone())["user_id"]
        admin_u = {"user_id": admin_id, "account_type": "admin", "full_name": "Admin"}
        cohorts = await ops.list_cohorts(user=admin_u)
        assert len(cohorts) >= 1
        tele = await ops.tele_recruit(user=admin_u)
        assert "requests" in tele

        # 5. Rider /me includes payout_summary & /payouts returns entries
        async with db.pool.connection() as conn:
            cur = await conn.execute("SELECT user_id, full_name, rider_type, plate_no, on_duty FROM rider JOIN app_user USING (user_id) LIMIT 1")
            rrow = await cur.fetchone()
        r_u = {
            "user_id": rrow["user_id"],
            "full_name": rrow["full_name"],
            "rider": {"rider_type": rrow["rider_type"], "plate_no": rrow["plate_no"], "on_duty": rrow["on_duty"]},
        }
        rme = await rider.me(user=r_u)
        assert "payout_summary" in rme
        rpayouts = await rider.payouts(user=r_u)
        assert "entries" in rpayouts and "total_bdt" in rpayouts

        # 6. Rate limiter suffix matcher catches /messages, /call-me, /pickup, /drop-off, /arrival
        assert main._match_rate_rule("POST", "/api/track/abc/messages") is not None
        assert main._match_rate_rule("POST", "/api/alerts/1/call-me") is not None
        assert main._match_rate_rule("POST", "/api/rider/trips/1/pickup") is not None
        assert main._match_rate_rule("POST", "/api/rider/trips/1/drop-off") is not None
        assert main._match_rate_rule("POST", "/api/staff/missions/1/arrival") is not None

    _run(_with_pool(scenario))
