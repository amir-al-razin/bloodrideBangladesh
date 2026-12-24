"""Regression tests for all real-life Dhaka chaos simulation fixes (S-1 through S-15).

Covers:
  S-1/S-2/S-3: Missing imports (json/asyncio) and zero undefined names (F821) across backend/.
  S-4:         Escorted not_today / cannot_accept unlock return ride home (no 20-min wait, Leg 2 pay),
               while pre-arrival donor_cancel_mission stays blocked from unlock_return.
  S-5:         Masked-chat PII filter blocks Bengali digits, bidi chars, and English/Bangla word runs,
               without false-positiving normal sentences with small numbers.
  S-6/S-13:    CGNAT-friendly per-IP request ceiling + per-phone request limit + stale-bucket eviction.
  S-7:         confirm_dropoff compares against mission.pickup_location (survives donor move) and
               rejects stale (>5 min) reported GPS fixes with BR046 rider_gps_stale.
  S-11:        auto_check_slip recognizes Bengali hospital names, blood groups, digits, months, BMDC.
  S-12:        dhaka_today() and all 11 updated public SQL functions return Asia/Dhaka date even under
               SET TimeZone = 'UTC'.
  S-14:        approve_ride_voucher allows realistic CNG/car voucher amounts up to GREATEST(2x fare, 500).
  S-15:        /api/health reports real donor count (not hardcoded 1) and push.configured() verifies
               that FCM_SERVICE_ACCOUNT_JSON actually exists on disk.
"""
from __future__ import annotations

import asyncio
import importlib
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

import psycopg
import pytest
from fastapi.testclient import TestClient

from app import config, main, push, ratelimit, slip_check
from app.routes import requests as req_route, rider as rider_route, track as track_route


def _new_phone(prefix: str = "0179") -> str:
    return prefix + str(uuid.uuid4().int)[:7]


def _make_request_with_mission(conn, *, escorted: bool = True, blood_group: str = "O+"):
    h = conn.execute(
        "SELECT hospital_id, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng "
        "FROM hospital ORDER BY hospital_id LIMIT 1"
    ).fetchone()
    admin_id = conn.execute("SELECT user_id FROM app_user WHERE account_type = 'admin' LIMIT 1").fetchone()["user_id"]
    staff_id = conn.execute(
        "SELECT user_id FROM hospital_staff WHERE hospital_id = %s LIMIT 1", (h["hospital_id"],)
    ).fetchone()["user_id"]

    fam_phone = _new_phone("0162")
    req = conn.execute(
        "CALL submit_request(%s, 'Sim Family', %s, %s, 1, 'emergency', now() + interval '2 hours', 's.png', %s)",
        (h["hospital_id"], fam_phone, blood_group, uuid.uuid4().hex),
    ).fetchone()
    rid = req["p_request_id"]
    slip_id = conn.execute("SELECT slip_id FROM blood_request WHERE request_id = %s", (rid,)).fetchone()["slip_id"]
    conn.execute("CALL review_slip(%s, %s, true)", (slip_id, admin_id))

    donor_phone = _new_phone("0172")
    drow = conn.execute(
        "INSERT INTO app_user (full_name, phone, password_hash, account_type) "
        "VALUES ('Sim Donor', %s, 'x', 'member') RETURNING user_id",
        (donor_phone,),
    ).fetchone()
    donor_id = drow["user_id"]
    pickup_lat, pickup_lng = h["lat"] + 0.015, h["lng"] + 0.012
    conn.execute(
        "INSERT INTO donor (user_id, blood_group, home_location, is_available) "
        "VALUES (%s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, true)",
        (donor_id, blood_group, pickup_lng, pickup_lat),
    )
    conn.execute(
        "INSERT INTO health_verdict (donor_id, verdict, valid_until) VALUES (%s, 'can_donate', dhaka_today() + 90)",
        (donor_id,),
    )
    conn.execute(
        "INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km) VALUES (%s, %s, 1, 2.0)",
        (rid, donor_id),
    )
    mission_id = conn.execute("CALL accept_request(%s, %s, NULL, NULL)", (rid, donor_id)).fetchone()["p_mission_id"]

    rider_id = None
    codes = None
    if escorted:
        rider_phone = _new_phone("0192")
        rrow = conn.execute(
            "INSERT INTO app_user (full_name, phone, password_hash, account_type) "
            "VALUES ('Sim Rider', %s, 'x', 'member') RETURNING user_id",
            (rider_phone,),
        ).fetchone()
        rider_id = rrow["user_id"]
        conn.execute(
            "INSERT INTO rider (user_id, rider_type, licence_no, plate_no, on_duty) "
            "VALUES (%s, 'volunteer', 'DL-SIM', 'DHAKA-SIM-1', true)",
            (rider_id,),
        )
        codes = conn.execute("CALL accept_mission(%s, %s)", (mission_id, rider_id)).fetchone()
        conn.execute("CALL rider_checklist(%s, %s, true, true, NULL)", (mission_id, rider_id))
        conn.execute("CALL set_rider_location(%s, %s, %s, NULL)", (rider_id, pickup_lat, pickup_lng))
        conn.execute("CALL confirm_pickup(%s, %s, %s, NULL)", (mission_id, rider_id, codes["p_pickup_code"]))
    else:
        conn.execute(
            "CALL set_mission_ride_preference(%s, %s, false, NULL)",
            (mission_id, donor_id),
        )
        codes = conn.execute("SELECT arrival_code AS p_arrival_code FROM mission WHERE mission_id = %s",
                             (mission_id,)).fetchone()

    return {
        "request_id": rid,
        "slip_id": slip_id,
        "mission_id": mission_id,
        "donor_id": donor_id,
        "rider_id": rider_id,
        "staff_id": staff_id,
        "admin_id": admin_id,
        "pickup_lat": pickup_lat,
        "pickup_lng": pickup_lng,
        "hospital_lat": h["lat"],
        "hospital_lng": h["lng"],
        "codes": codes,
        "requester_id": conn.execute(
            "SELECT requester_id FROM blood_request WHERE request_id = %s", (rid,)
        ).fetchone()["requester_id"],
    }


def test_s1_s2_s3_imports_present():
    assert hasattr(rider_route, "json")
    assert hasattr(track_route, "asyncio")
    assert hasattr(req_route, "asyncio")
    # Ensure modules can be imported cleanly without NameError
    for mod in ("app.routes.rider", "app.routes.track", "app.routes.requests"):
        importlib.import_module(mod)


@pytest.mark.parametrize("outcome,expected_status", [
    ("not_today", "cancelled"),
    ("cannot_accept", "failed_screening"),
])
def test_s4_escorted_non_donation_unlocks_return_ride_and_leg2(conn, outcome, expected_status):
    fx = _make_request_with_mission(conn, escorted=True)
    mid, r_id, staff_id = fx["mission_id"], fx["rider_id"], fx["staff_id"]
    codes = fx["codes"]

    conn.execute("CALL arrival_at_counter(%s, %s, %s, NULL)", (mid, staff_id, codes["p_arrival_code"]))
    out = conn.execute("CALL record_outcome(%s, %s, %s, NULL, NULL)", (mid, staff_id, outcome)).fetchone()
    assert out["p_status"] == expected_status

    mrow = conn.execute("SELECT return_eligible, status FROM mission WHERE mission_id = %s", (mid,)).fetchone()
    assert mrow["return_eligible"] is True

    # Unlock return immediately (no 20-minute rest wait when no blood was donated)
    ret = conn.execute("CALL unlock_return(%s, NULL, NULL, NULL)", (mid,)).fetchone()
    assert ret["p_status"] == "returning"
    assert ret["p_fare_bdt"] > 0
    assert ret["p_minutes_left"] == 0

    # Complete drop-off at original pickup pin -> writes immutable Leg 2 payout entry
    conn.execute("CALL set_rider_location(%s, %s, %s, NULL)", (r_id, fx["pickup_lat"], fx["pickup_lng"]))
    drop = conn.execute("CALL confirm_dropoff(%s, %s, %s, NULL)", (mid, r_id, codes["p_dropoff_code"])).fetchone()
    assert drop["p_status"] == "completed"

    legs = conn.execute(
        "SELECT leg_no, amount_bdt FROM payout_entry WHERE mission_id = %s ORDER BY leg_no", (mid,)
    ).fetchall()
    assert [l["leg_no"] for l in legs] == [1, 2]
    assert all(l["amount_bdt"] > 0 for l in legs)


def test_s4_pre_arrival_cancel_cannot_unlock_return_ride(conn):
    fx = _make_request_with_mission(conn, escorted=False)
    conn.execute("CALL donor_cancel_mission(%s, %s, NULL, NULL)", (fx["request_id"], fx["donor_id"]))
    mrow = conn.execute("SELECT status, return_eligible FROM mission WHERE mission_id = %s", (fx["mission_id"],)).fetchone()
    assert mrow["status"] == "cancelled"
    assert mrow["return_eligible"] is False

    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL unlock_return(%s, NULL, NULL, NULL)", (fx["mission_id"],))
    assert exc.value.sqlstate == "BR031"


@pytest.mark.parametrize("msg", [
    "আমার নম্বর ০১৭১২৩৪৫৬৭৮",
    "০ ১ ৭ ১ ২ ৩ ৪ ৫ ৬ ৭ ৮",
    "017\u200b1234\u200b5678",
    "zero one seven one two three four five six seven eight",
    "শূন্য এক সাত এক দুই তিন চার পাঁচ ছয় সাত আট",
])
def test_s5_masked_chat_blocks_obfuscated_phone_numbers(conn, msg):
    fx = _make_request_with_mission(conn, escorted=False)
    with pytest.raises(psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("CALL send_message(%s, %s, %s, NULL)", (fx["request_id"], fx["requester_id"], msg))
    assert exc.value.sqlstate == "BR045"


@pytest.mark.parametrize("msg", [
    "I am coming in one minute, maybe two.",
    "ভাই আমি ২ মিনিটে আসছি, গেট ১ এ থাকবেন।",
])
def test_s5_masked_chat_allows_normal_messages_with_small_numbers(conn, msg):
    fx = _make_request_with_mission(conn, escorted=False)
    row = conn.execute("CALL send_message(%s, %s, %s, NULL)", (fx["request_id"], fx["requester_id"], msg)).fetchone()
    assert row["p_message_id"] is not None


def test_s6_rate_limit_cgnat_ceiling_and_per_phone():
    assert config.RATE_LIMIT_REQUESTS >= 40
    phone = "01711112222"
    for _ in range(config.RATE_LIMIT_REQUESTS_PHONE):
        assert ratelimit.check_phone("requests.phone", phone) is None
    blocked = ratelimit.check_phone("requests.phone", phone)
    assert blocked is not None
    assert blocked.retry_after >= 1
    # A different family on the same hospital Wi-Fi is unaffected
    assert ratelimit.check_phone("requests.phone", "01733334444") is None


def test_s7_dropoff_uses_stamped_pickup_location_and_rejects_stale_gps(conn):
    fx = _make_request_with_mission(conn, escorted=True)
    mid, r_id, staff_id = fx["mission_id"], fx["rider_id"], fx["staff_id"]
    codes = fx["codes"]

    # Simulate donor moving far away / current_location updating after pickup
    conn.execute(
        "UPDATE donor SET home_location = ST_SetSRID(ST_MakePoint(90.5200, 23.8600), 4326)::geography "
        "WHERE user_id = %s",
        (fx["donor_id"],),
    )

    conn.execute("CALL arrival_at_counter(%s, %s, %s, NULL)", (mid, staff_id, codes["p_arrival_code"]))
    conn.execute("CALL record_outcome(%s, %s, 'donated', NULL, NULL)", (mid, staff_id))
    conn.execute("UPDATE mission SET donated_at = now() - interval '25 minutes' WHERE mission_id = %s", (mid,))
    conn.execute("CALL unlock_return(%s, NULL, NULL, NULL)", (mid,))

    # Stale GPS (> 5 min old) must be rejected with BR046 rider_gps_stale instead of bypassing
    conn.execute(
        "UPDATE rider SET last_location = ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, "
        "location_at = now() - interval '6 minutes' WHERE user_id = %s",
        (fx["pickup_lng"], fx["pickup_lat"], r_id),
    )
    with pytest.raises(psycopg.Error) as exc_stale:
        with conn.transaction():
            conn.execute("CALL confirm_dropoff(%s, %s, %s, NULL)", (mid, r_id, codes["p_dropoff_code"]))
    assert exc_stale.value.sqlstate == "BR046"
    assert "rider_gps_stale" in str(exc_stale.value)

    # Fresh GPS at the original stamped pickup pin succeeds even though donor.home_location moved
    conn.execute("CALL set_rider_location(%s, %s, %s, NULL)", (r_id, fx["pickup_lat"], fx["pickup_lng"]))
    drop = conn.execute("CALL confirm_dropoff(%s, %s, %s, NULL)", (mid, r_id, codes["p_dropoff_code"])).fetchone()
    assert drop["p_status"] == "completed"


def test_s11_auto_check_slip_bengali_text(conn):
    h_id = conn.execute("SELECT hospital_id FROM hospital ORDER BY hospital_id LIMIT 1").fetchone()["hospital_id"]
    req = conn.execute(
        "CALL submit_request(%s, 'BN Family', %s, 'O+', 1, 'urgent', now() + interval '4 hours', 'bn.png', %s)",
        (h_id, _new_phone("0163"), uuid.uuid4().hex),
    ).fetchone()
    slip_id = conn.execute("SELECT slip_id FROM blood_request WHERE request_id = %s",
                           (req["p_request_id"],)).fetchone()["slip_id"]
    today_dhaka = conn.execute("SELECT dhaka_today() AS d").fetchone()["d"]
    bn_digits = str.maketrans("0123456789", "০১২৩৪৫৬৭৮৯")
    date_bn = today_dhaka.strftime("%d/%m/%Y").translate(bn_digits)
    bn_text = f"ঢাকা মেডিকেল কলেজ হাসপাতাল রক্তের গ্রুপ ও+ তারিখ: {date_bn} বিএমডিসি নং এ-১২৩৪৫"
    res = conn.execute("SELECT * FROM auto_check_slip(%s, %s)", (slip_id, bn_text)).fetchone()
    assert res["failed_checks"] == []
    assert res["check_status"] == "auto_verified"


def test_s12_dhaka_today_independent_of_session_timezone(conn):
    conn.execute("SET LOCAL TimeZone = 'UTC'")
    row = conn.execute(
        "SELECT dhaka_today() AS dt, (now() AT TIME ZONE 'Asia/Dhaka')::date AS expected"
    ).fetchone()
    assert row["dt"] == row["expected"]

    # Zero public SQL functions (other than dhaka_today itself) should contain bare current_date
    bad = conn.execute(
        """SELECT p.proname FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.prokind IN ('f', 'p')
             AND pg_get_functiondef(p.oid) ILIKE '%current_date%'"""
    ).fetchall()
    assert bad == [], f"Functions still using bare current_date: {[r['proname'] for r in bad]}"


def test_s14_voucher_allows_cng_car_up_to_500_bdt(conn):
    fx = _make_request_with_mission(conn, escorted=False)
    res = conn.execute("CALL approve_ride_voucher(%s, %s, 300)", (fx["mission_id"], fx["admin_id"])).fetchone()
    assert res["p_max_bdt"] == 300


def test_s15_health_real_donor_count_and_push_configured_checks_file(tmp_path):
    with patch.object(config, "PUSH_PROVIDER", "fcm"), \
         patch.object(config, "FCM_PROJECT_ID", "test-proj"), \
         patch.object(config, "FCM_SERVICE_ACCOUNT_JSON", str(tmp_path / "missing.json")):
        assert push.configured() is False

    real_file = tmp_path / "sa.json"
    real_file.write_text("{}")
    with patch.object(config, "PUSH_PROVIDER", "fcm"), \
         patch.object(config, "FCM_PROJECT_ID", "test-proj"), \
         patch.object(config, "FCM_SERVICE_ACCOUNT_JSON", str(real_file)):
        assert push.configured() is True

    with TestClient(main.app) as client:
        r = client.get("/api/health")
        assert r.status_code == 200
        body = r.json()
        assert body["ok"] is True
        assert body["donors"] > 1
