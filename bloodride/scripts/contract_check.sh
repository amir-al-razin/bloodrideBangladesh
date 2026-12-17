#!/usr/bin/env bash
# The JSON contract each surface depends on. If a payload loses a key, the screen that reads it breaks
# silently on someone else's laptop, so this runs in CI on every pull request.
#
#   bash scripts/contract_check.sh                  (needs ./run.sh: the API on :8000)
#   CONTRACT_API=http://10.0.2.2:8000 bash ...       (another host)
#
# Two kinds of line: "must have" for keys a screen reads, and "must not have" for the promises. The
# negative contracts are the ones I would defend in a viva: no tracking token echoed back, no phone
# number on the family's page.
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
API=${CONTRACT_API:-http://localhost:8000}
. "$ROOT/scripts/db_env.sh"
PSQL="psql -h $DB_HOST -p $DB_PORT -U $DB_USER -d bloodride -Atc"
JAR=$(mktemp -d); trap 'rm -rf "$JAR"' EXIT
C="curl -sS --max-time 5"
FAILED=0; PASSED=0

fail() { echo "  BROKEN   $1"; FAILED=$((FAILED + 1)); }
pass() { echo "  ok       $1"; PASSED=$((PASSED + 1)); }

need() {  # need <label> <json> <key> [<key> ...]
  local label=$1 body=$2; shift 2
  # an empty list cannot break a screen; there is no item to have a shape
  if [ "$(echo "$body" | tr -d '[:space:]')" = "[]" ]; then
    pass "$label (empty list, nothing to assert)"
    return
  fi
  local missing=""
  for key in "$@"; do
    echo "$body" | grep -q "\"$key\"" || missing="$missing $key"
  done
  [ -n "$missing" ] && fail "$label:$missing" || pass "$label"
}

must_not() {  # must_not <label> <json> <key>
  if echo "$2" | grep -q "\"$3\""; then fail "$1: \"$3\" must not be there"; else pass "$1 (no $3)"; fi
}

login() { $C -c "$JAR/$1" -X POST "$API/api/auth/login" -H 'Content-Type: application/json' \
            -d "{\"phone\":\"$2\",\"password\":\"$3\"}" >/dev/null; }

echo "== JSON contracts"

# one pending request, so a queue or a board is never empty when we look
python3 "$ROOT/scripts/contract_fixture.py" "$API" >/dev/null || echo "  (no fixture request; some lists may be empty)"

DONOR=$($PSQL "SELECT u.phone FROM donor_alert a JOIN app_user u ON u.user_id = a.donor_id
                ORDER BY a.request_id DESC LIMIT 1")
DONOR=${DONOR:-01800000001}
DONOR_PASS=sprint2-login
case "$DONOR" in 018000000*) DONOR_PASS=bloodride123 ;; esac
REQ=$($PSQL "SELECT a.request_id FROM donor_alert a JOIN app_user u ON u.user_id = a.donor_id
              WHERE u.phone = '$DONOR' ORDER BY a.request_id DESC LIMIT 1")
RIDER=$($PSQL "SELECT u.phone FROM rider r JOIN app_user u ON u.user_id = r.user_id ORDER BY r.user_id LIMIT 1")
RIDER=${RIDER:-01900000001}
TOKEN=$($PSQL "SELECT tracking_token FROM blood_request ORDER BY request_id DESC LIMIT 1")

# ---- donor app and donor page
login donor "$DONOR" "$DONOR_PASS"
need "donor profile" "$($C -b "$JAR/donor" "$API/api/me/profile")" \
     blood_group community health_verdict can_donate_from quiet_hours max_km alerts_per_week is_available donations
must_not "donor inbox" "$($C -b "$JAR/donor" "$API/api/me/alerts")" phone   # no family number in the inbox
need "donor inbox" "$($C -b "$JAR/donor" "$API/api/me/alerts")" \
     request_id blood_group response sent_at request_status hospital distance_km
[ -n "$REQ" ] && need "one alert (donor app)" "$($C -b "$JAR/donor" "$API/api/alerts/$REQ")" \
     mission_status arrival_code pickup_code dropoff_code component request_mode rest_minutes_left rider_card hospital_lat hospital_lng rider_lat rider_lng
[ -n "$REQ" ] && must_not "one alert (donor app)" "$($C -b "$JAR/donor" "$API/api/alerts/$REQ")" requester_phone

# a donor may read the masked thread of a request they were asked about, and no other. The family's
# messages are about a patient; a donor who was never alerted has no business in that thread.
OTHER_REQ=$($PSQL "SELECT r.request_id FROM blood_request r
                    WHERE NOT EXISTS (SELECT 1 FROM donor_alert a
                                        JOIN app_user u ON u.user_id = a.donor_id
                                       WHERE a.request_id = r.request_id AND u.phone = '$DONOR')
                    ORDER BY r.request_id DESC LIMIT 1")
if [ -n "$OTHER_REQ" ]; then
  THREAD_HTTP=$($C -o "$JAR/thread.json" -w '%{http_code}' -b "$JAR/donor" \
                 "$API/api/alerts/$OTHER_REQ/messages")
  if [ "$THREAD_HTTP" = "403" ]; then
    pass "another donor's thread is refused (HTTP 403)"
  else
    fail "another donor's thread is refused: HTTP $THREAD_HTTP $(head -c 160 "$JAR/thread.json")"
  fi
else
  fail "another donor's thread is refused (no request this donor was not alerted on)"
fi

# ---- rider app
login rider "$RIDER" sprint2-login
need "rider home" "$($C -b "$JAR/rider" "$API/api/rider/me")" full_name plate_no on_duty rider_type
TRIPS_JSON=$($C -b "$JAR/rider" "$API/api/rider/trips")
need "rider trips" "$TRIPS_JSON" active open
must_not "rider trips (no pickup_code)" "$TRIPS_JSON" pickup_code
must_not "rider trips (no dropoff_code)" "$TRIPS_JSON" dropoff_code
must_not "rider trips (no arrival_code)" "$TRIPS_JSON" arrival_code

# ---- the donor's number: on the rider's payload only between accept and pickup
# Two sides, because either one alone is a promise nobody made:
#   * present while the trip is en_route and pickup is not confirmed, or the rider cannot call a donor
#     who cannot find the gate, and the three digits on the booking are useless;
#   * absent the moment pickup is confirmed, or a number outlives the one moment it was allowed for.
# The trip is created here when the demo data has none, so the check can never pass by skipping. It
# leaves one request behind, exactly like scripts/demo_state.sh, and it never deletes anything.
live_mission() {
  $PSQL "SELECT m.mission_id || '|' || u.phone FROM mission m JOIN app_user u ON u.user_id = m.rider_id
          WHERE m.rider_id IS NOT NULL AND m.status = 'en_route' AND m.pickup_at IS NULL
          ORDER BY m.mission_id DESC LIMIT 1"
}

make_live_mission() {
  local circle code rid donor phone mission rider
  circle=$($PSQL "SELECT community_id FROM community WHERE kind = 'institution' ORDER BY community_id LIMIT 1")
  code=$($PSQL "SELECT code FROM community_invite WHERE community_id = $circle AND kind = 'family' LIMIT 1")
  [ -n "$circle" ] && [ -n "$code" ] || return 0
  python3 - "$JAR/contract-slip.png" <<'SLIP'
import struct, sys, uuid, zlib
def chunk(tag, data):
    return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data))
png = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 2, 2, 8, 2, 0, 0, 0))
       + chunk(b'IDAT', zlib.compress(b'\x00\xff\x00\x00\x00\x00\x00\x00\xff\xff\xff\xff\xff\xff\xff\xff'))
       + chunk(b'IEND', b''))
open(sys.argv[1], 'wb').write(png + uuid.uuid4().bytes)
SLIP
  rid=$($C -X POST "$API/api/requests" \
        -F hospital_id=1 -F full_name="Contract Check" -F phone="018$(( RANDOM % 90000000 + 10000000 ))" \
        -F blood_group=AB- -F bags_needed=1 -F urgency=urgent \
        -F needed_by="$(date -d '+6 hours' +%Y-%m-%dT%H:%M)" \
        -F community_id="$circle" -F community_code="$code" \
        -F "slip=@$JAR/contract-slip.png;type=image/png" \
      | python3 -c "import json,sys; print(json.load(sys.stdin)['request_id'])" 2>/dev/null)
  [ -n "$rid" ] || return 0
  login staff 01500000001 bloodride123
  $C -b "$JAR/staff" -X POST "$API/api/staff/requests/$rid/approve" >/dev/null
  donor=$($PSQL "SELECT a.donor_id FROM donor_alert a
                  WHERE a.request_id = $rid
                    AND EXISTS (SELECT 1 FROM health_verdict hv
                                 WHERE hv.donor_id = a.donor_id AND hv.verdict = 'can_donate')
                    AND NOT EXISTS (SELECT 1 FROM mission m WHERE m.donor_id = a.donor_id
                          AND m.status NOT IN ('completed','cancelled','failed_screening'))
                  ORDER BY a.round_no, a.distance_km LIMIT 1")
  [ -n "$donor" ] || return 0
  phone=$($PSQL "SELECT phone FROM app_user WHERE user_id = $donor")
  case "$phone" in
    018000000*) login "donor-$rid" "$phone" bloodride123 ;;
    *)          login "donor-$rid" "$phone" sprint2-login ;;
  esac
  $C -b "$JAR/donor-$rid" -X POST "$API/api/alerts/$rid/accept" -H 'Content-Type: application/json' -d '{}' >/dev/null
  mission=$($PSQL "SELECT mission_id FROM mission WHERE request_id = $rid ORDER BY mission_id DESC LIMIT 1")
  [ -n "$mission" ] || return 0
  rider=$($PSQL "SELECT u.phone FROM rider r JOIN app_user u ON u.user_id = r.user_id
                  WHERE r.on_duty
                    AND NOT EXISTS (SELECT 1 FROM mission m WHERE m.rider_id = r.user_id
                          AND m.status NOT IN ('completed','cancelled','failed_screening'))
                  ORDER BY r.user_id LIMIT 1")
  [ -n "$rider" ] || return 0
  login "rider-$mission" "$rider" sprint2-login
  $C -b "$JAR/rider-$mission" -X POST "$API/api/rider/trips/$mission/accept" >/dev/null
  $C -b "$JAR/rider-$mission" -X POST "$API/api/rider/trips/$mission/checklist" \
     -H 'Content-Type: application/json' -d '{"helmet":true,"phone_charged":true}' >/dev/null
  echo "$mission|$rider"
}

PAIR=$(live_mission)
[ -n "$PAIR" ] || PAIR=$(make_live_mission)
if [ -z "$PAIR" ]; then
  fail "a trip before pickup (the donor's call number)"
  echo "        no trip in hand and no alertable donor left. Run: bash scripts/reset.sh"
else
  CALL_MISSION=${PAIR%%|*}
  CALL_RIDER=${PAIR#*|}
  login call-rider "$CALL_RIDER" sprint2-login
  TRIP_BEFORE=$($C -b "$JAR/call-rider" "$API/api/rider/trips/$CALL_MISSION")
  need "rider trip before pickup (the donor's call number)" "$TRIP_BEFORE" donor_phone
  # the pickup needs the rider within 300 m and the checklist ticked, so do what a rider does
  COORDS=$($PSQL "SELECT round(ST_Y(d.home_location::geometry)::numeric, 6) || ' ' ||
                         round(ST_X(d.home_location::geometry)::numeric, 6)
                    FROM mission m JOIN donor d ON d.user_id = m.donor_id
                   WHERE m.mission_id = $CALL_MISSION")
  if [ -n "$COORDS" ]; then
    $C -b "$JAR/call-rider" -X POST "$API/api/rider/me/location" -H 'Content-Type: application/json' \
       -d "{\"lat\":${COORDS% *},\"lng\":${COORDS#* }}" >/dev/null
  fi
  PICKUP_CODE=$($PSQL "SELECT btrim(pickup_code) FROM mission WHERE mission_id = $CALL_MISSION")
  PICKUP_HTTP=$($C -o "$JAR/pickup.json" -w '%{http_code}' -b "$JAR/call-rider" \
                  -X POST "$API/api/rider/trips/$CALL_MISSION/pickup" \
                  -H 'Content-Type: application/json' -d "{\"code\":\"$PICKUP_CODE\"}")
  if [ "$PICKUP_HTTP" = "200" ]; then
    pass "the pickup went through (HTTP 200)"
  else
    fail "the pickup went through: HTTP $PICKUP_HTTP $(head -c 160 "$JAR/pickup.json")"
  fi
  TRIP_AFTER=$($C -b "$JAR/call-rider" "$API/api/rider/trips/$CALL_MISSION")
  must_not "rider trip after pickup (the call number is gone)" "$TRIP_AFTER" donor_phone
fi

# ---- hospital side
login staff 01500000001 bloodride123
need "staff queue" "$($C -b "$JAR/staff" "$API/api/staff/queue")" request_id slip_id hospital blood_group requester minutes_waiting
need "staff counter" "$($C -b "$JAR/staff" "$API/api/staff/counter")" mission_id donor_first_name status rest_minutes_left fare_leg1

# ---- family pages, signed out
need "public hospitals" "$($C "$API/api/hospitals")" hospital_id name address
need "public circles" "$($C "$API/api/communities")" community_id name kind
BOARD=$($C "$API/api/track/$TOKEN")
need "family board" "$BOARD" request_id hospital blood_group status alerted seen accepted donors slip_status
must_not "family board" "$BOARD" tracking_token    # the link is the secret; it is never echoed back
must_not "family board" "$BOARD" phone             # the promise: no donor number reaches a family
need "family thread" "$($C "$API/api/track/$TOKEN/messages")" message_id from_role body created_at

# ---- the team
login ops 01700000000 bloodride123
need "ops attention" "$($C -b "$JAR/ops" "$API/api/ops/attention")" count items
need "ops reports" "$($C -b "$JAR/ops" "$API/api/ops/reports")" \
     approval_wait unfilled circle_yield referrals rider_fares
need "ops calls" "$($C -b "$JAR/ops" "$API/api/ops/calls")" relay_id
need "ops contacts" "$($C -b "$JAR/ops" "$API/api/ops/contacts")" role phone

# ---- the circle leader
login leader 01750000001 bloodride123
need "leader circle" "$($C -b "$JAR/leader" "$API/api/leader/circle")" circle counts members invites
must_not "leader circle" "$($C -b "$JAR/leader" "$API/api/leader/circle")" verdict

echo
echo "$PASSED contract lines hold, $FAILED broke"
[ "$FAILED" -eq 0 ] || exit 1
