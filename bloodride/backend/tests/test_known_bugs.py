"""Known bugs, written as checks. Package 6, the adversary. The numbers are in docs/BUGS.md.

Every test states a rule the team's own documents promise, and breaks it on purpose.

While a bug is open its test is marked  xfail(raises=AssertionError, strict=True):
  * CI stays green, and the report shows an `x`, so the bug is on record in every run.
  * `raises=AssertionError` means only the promise being broken counts as the expected failure.
    A setup error, a missing table or a typo is a different exception, so it still fails loudly
    instead of hiding behind the marker.
  * `strict=True` means that the day someone fixes the bug the test passes, pytest reports that as
    a failure, and the person who fixed it must delete the marker. A fixed bug is then guarded
    for good.

Do not delete a test to make a run green. Delete the marker, when the bug is fixed.

The route functions are called directly, with the test's own rolled-back transaction standing in for
the connection pool, so nothing here is ever committed and there is nothing to clean up.
"""
import asyncio
import json
import math
import sys
import uuid

import pytest

from app import db
from app.routes import alerts, donors, rider, track
from test_counter import a_mission_ready, at_the_counter, staff_of
from test_phase1 import a_community, a_donor, a_request

open_bug = lambda n, why: pytest.mark.xfail(raises=AssertionError, strict=True, reason=f"bug {n}: {why}")  # noqa: E731


# ---------- a stand-in for the pool: the route code runs on this test's own transaction -------------
class _Cursor:
    def __init__(self, cur):
        self._cur = cur
        self.rowcount = cur.rowcount

    async def fetchone(self):
        return self._cur.fetchone()

    async def fetchall(self):
        return self._cur.fetchall()


class _NoTransaction:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False


class _Conn:
    def __init__(self, conn):
        self._conn = conn

    async def execute(self, sql, params=None):
        return _Cursor(self._conn.execute(sql, params))

    def transaction(self):
        return _NoTransaction()


class _Lease:
    def __init__(self, conn):
        self._conn = conn

    async def __aenter__(self):
        return self._conn

    async def __aexit__(self, *exc):
        return False


class _Pool:
    def __init__(self, conn):
        self._conn = _Conn(conn)

    def connection(self):
        return _Lease(self._conn)


def _run(coro):
    if sys.platform == "win32":
        return asyncio.run(coro, loop_factory=asyncio.SelectorEventLoop)
    return asyncio.run(coro)


def call(conn, coro):
    """Run a route function against this test's transaction."""
    previous = db.pool
    db.pool = _Pool(conn)
    try:
        return _run(coro)
    finally:
        db.pool = previous


def metres(lat1, lng1, lat2, lng2):
    r = 6_371_000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (math.sin((p2 - p1) / 2) ** 2
         + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lng2 - lng1) / 2) ** 2)
    return 2 * r * math.asin(math.sqrt(a))


def strings_in(payload):
    """Every string value anywhere in a payload, so a renamed key cannot hide a leak."""
    if isinstance(payload, dict):
        for v in payload.values():
            yield from strings_in(v)
    elif isinstance(payload, (list, tuple)):
        for v in payload:
            yield from strings_in(v)
    elif isinstance(payload, str):
        yield payload


# ======================================================================================================
# Bug 15: the three codes are only worth something if the rider does not hold them.
#   docs/DECISIONS.md, 2026-12-05: "The donor gives the rider a pickup code, the donor shows the
#   blood bank counter an arrival code." Today the rider's own screen prints all three.
# ======================================================================================================
@open_bug(15, "the rider's API response carries the pickup, drop-off and arrival codes")
def test_the_rider_is_never_sent_the_codes_the_donor_has_to_say(conn):
    mission, rider_id, codes, rid, donor = a_mission_ready(conn)
    me = {"user_id": rider_id}
    detail = call(conn, rider.trip(mission, user=me))
    listing = call(conn, rider.trips(user=me))
    seen = set(strings_in(detail)) | set(strings_in(listing["active"]))
    held = {name: codes[key] for name, key in (("pickup", "p_pickup_code"), ("drop-off", "p_dropoff_code"),
                                                ("arrival", "p_arrival_code")) if codes[key] in seen}
    assert not held, f"the rider is sent the {', '.join(held)} code, so the donor proves nothing: {held}"


@open_bug(15, "the donor's API response has no pickup or drop-off code to read out")
def test_the_donor_is_given_the_pickup_and_drop_off_codes_to_say(conn):
    mission, rider_id, codes, rid, donor = a_mission_ready(conn)
    seen = set(strings_in(call(conn, alerts.alert_details(rid, user={"user_id": donor}))))
    missing = [name for name, key in (("pickup", "p_pickup_code"), ("drop-off", "p_dropoff_code"))
               if codes[key] not in seen]
    assert not missing, f"the donor's screen is never sent the {' or '.join(missing)} code"


# ======================================================================================================
# Bug 17: a circle is only a trusted circle if membership was proven.
#   docs/PLAN_PHASE1.md S1-2: "A donor cannot join by typing a name; a test proves it."
# ======================================================================================================
@open_bug(17, "sign-up records membership as proven with no invite code and no email check")
def test_signing_up_with_a_circle_id_and_no_proof_is_not_membership(conn):
    circle = a_community(conn)                       # join_policy 'invite': a code is the proof
    phone = "0165" + str(uuid.uuid4().int)[:7]
    uid = conn.execute("CALL register_donor('Fresh Donor', %s, 'secret1', 'AB-', 23.73, 90.39, %s, NULL, NULL)",
                       (phone, circle)).fetchone()["p_user_id"]
    row = conn.execute("SELECT proven_by FROM community_member WHERE community_id = %s AND user_id = %s",
                       (circle, uid)).fetchone()
    assert row is None, f"a brand-new donor is a member, proven_by={row['proven_by']!r}, with no code and no email"


@open_bug(17, "POST /api/me/settings makes any donor a member of any circle, proven_by 'leader'")
def test_a_donor_cannot_join_a_circle_by_sending_its_id(conn):
    donor = a_donor(conn)
    circle = a_community(conn)
    call(conn, donors.update_settings(donors.Settings(community_id=circle), user={"user_id": donor}))
    row = conn.execute("SELECT proven_by FROM community_member WHERE community_id = %s AND user_id = %s",
                       (circle, donor)).fetchone()
    assert row is None, f"the donor sent a circle id and became a member, proven_by={row['proven_by']!r}"


# ======================================================================================================
# Bug 18 and 19: what the family page may know about the donor.
#   docs/DECISIONS.md, 2026-12-05: "Family and donor see each other's first name only."
#   docs/DECISIONS.md, 2026-12-01: a donor's home is the second most sensitive thing we hold.
# ======================================================================================================
@open_bug(18, "GET /api/track/<token> sends the donor's full name, and the page prints it")
def test_the_family_page_names_the_donor_by_first_name_only(conn):
    mission, rider_id, codes, rid, donor = a_mission_ready(conn)
    conn.execute("UPDATE app_user SET full_name = 'Karim Hossain' WHERE user_id = %s", (donor,))
    token = conn.execute("SELECT tracking_token FROM blood_request WHERE request_id = %s",
                         (rid,)).fetchone()["tracking_token"]
    board = _run(track.snapshot(_Conn(conn), token))
    names = [d["donor"] for d in board["donors"]]
    assert names == ["Karim"], f"the family page is sent {names}"


@open_bug(19, "the route line the family receives starts at the donor's front door")
def test_the_family_payload_holds_no_point_near_the_donors_home(conn):
    mission, rider_id, codes, rid, donor = a_mission_ready(conn)
    home = conn.execute("""SELECT ST_Y(home_location::geometry) AS lat, ST_X(home_location::geometry) AS lng
                             FROM donor WHERE user_id = %s""", (donor,)).fetchone()
    hospital = conn.execute("""SELECT ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng
                                 FROM hospital WHERE hospital_id = 1""").fetchone()
    # what the rider's accept stores: the road from the donor's home to the hospital
    line = {"type": "LineString", "coordinates": [
        [home["lng"], home["lat"]],
        [(home["lng"] + hospital["lng"]) / 2, (home["lat"] + hospital["lat"]) / 2],
        [hospital["lng"], hospital["lat"]]]}
    conn.execute("UPDATE trip SET route_geojson = %s::jsonb, route_minutes = 12 WHERE mission_id = %s AND leg_no = 1",
                 (json.dumps(line), mission))
    token = conn.execute("SELECT tracking_token FROM blood_request WHERE request_id = %s",
                         (rid,)).fetchone()["tracking_token"]
    board = _run(track.snapshot(_Conn(conn), token))
    points = (board["donors"][0].get("route") or {}).get("coordinates", [])
    near = [p for p in points if metres(p[1], p[0], home["lat"], home["lng"]) < 100]
    assert not near, f"{len(near)} point(s) of the family's route are within 100 m of the donor's home"


# ======================================================================================================
# Bug 20: the blood bank's word, and a permanent no, have to stick.
#   AGENTS.md: "Cannot accept stops future alerts." PROJECT.md: a permanent condition "can't donate,
#   permanently".
# ======================================================================================================
@open_bug(20, "Cannot accept only switches alerts off, and the donor switches them back on")
def test_cannot_accept_keeps_the_donor_out_after_they_switch_alerts_back_on(conn):
    mission, rider_id, codes, rid, donor = at_the_counter(conn)
    conn.execute("CALL record_outcome(%s, %s, 'cannot_accept', NULL, NULL)", (mission, staff_of(conn)))
    conn.execute("UPDATE donor SET is_available = true WHERE user_id = %s", (donor,))   # POST /api/me/settings
    later, _ = a_request(conn)
    ring = {r["donor_id"] for r in conn.execute("SELECT donor_id FROM donors_in_ring(%s, 15)", (later,))}
    assert donor not in ring, "the blood bank refused this donor, and one tap in Settings put them back in the search"


@open_bug(20, "set_health_verdict overwrites a permanent 'cannot' when the donor answers again")
def test_answering_the_questionnaire_again_cannot_lift_a_permanent_no(conn):
    donor = a_donor(conn, verdict=None)
    key = conn.execute("""SELECT q_key FROM health_question
                           WHERE active AND block_days IS NULL ORDER BY sort LIMIT 1""").fetchone()["q_key"]
    first = conn.execute("CALL set_health_verdict(%s, %s::text[], NULL)", (donor, [key])).fetchone()["p_verdict"]
    if first != "cannot":
        pytest.fail(f"setup: a permanent answer gave {first!r}, not 'cannot'")
    again = conn.execute("CALL set_health_verdict(%s, %s::text[], NULL)", (donor, [])).fetchone()["p_verdict"]
    assert again == "cannot", f"answering 'no' to everything the second time turned a permanent no into {again!r}"
