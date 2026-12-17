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

# ---- rider app
login rider "$RIDER" sprint2-login
need "rider home" "$($C -b "$JAR/rider" "$API/api/rider/me")" full_name plate_no on_duty rider_type
TRIPS_JSON=$($C -b "$JAR/rider" "$API/api/rider/trips")
need "rider trips" "$TRIPS_JSON" active open
must_not "rider trips (no pickup_code)" "$TRIPS_JSON" pickup_code
must_not "rider trips (no dropoff_code)" "$TRIPS_JSON" dropoff_code
must_not "rider trips (no arrival_code)" "$TRIPS_JSON" arrival_code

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
