#!/usr/bin/env bash
# Puts the system into a realistic busy state, so every screen has something true on it.
# Four real requests, driven through the real API, stopping at four different points:
#
#   no_rider    approved, a donor said yes, nobody has taken the trip (and it is 6 minutes old)
#   at_counter  a rider took it, ticked the checklist, picked the donor up, the counter confirmed
#   resting     the bag was taken two minutes ago, so the ride home is still locked
#   returning   the rest is over, the way home is booked and unlocked
#
#   bash scripts/demo_state.sh      # then open /staff, /ops, /rider, /donor
#
# It is safe to run more than once: every request it makes is new. It never deletes anything.
set -euo pipefail
API=${API_URL:-http://localhost:8000}
. "$(dirname "$0")/db_env.sh"
DB="psql -h $DB_HOST -p $DB_PORT -U $DB_USER -d bloodride -At"
JAR=$(mktemp -d); trap 'rm -rf "$JAR"' EXIT
PASS=${DEMO_DONOR_PASSWORD:-sprint2-login}

j() { python3 -c "import json,sys; d=json.load(sys.stdin); print(d$1)"; }
say() { printf '  %s\n' "$*"; }

login() {  # login <jar> <phone> <password>
  curl -fsS -c "$JAR/$1" -X POST "$API/api/auth/login" -H 'Content-Type: application/json' \
    -d "{\"phone\":\"$2\",\"password\":\"$3\"}" > /dev/null
}

slip() {  # a valid, unique little PNG
  python3 - "$1" <<'PY'
import struct, zlib, sys
def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
png = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 2, 2, 8, 2, 0, 0, 0))
       + chunk(b'IDAT', zlib.compress(b'\x00\xff\x00\x00\x00\x00\x00\x00\xff\xff\xff\xff\xff\xff\xff\xff'))
       + chunk(b'IEND', b''))
open(sys.argv[1], 'wb').write(png)
PY
  printf 'demo-%s-%s' "$RANDOM" "$(date +%s%N)" >> "$1"
}

CIRCLE=$($DB -c "SELECT community_id FROM community WHERE kind = 'institution' ORDER BY community_id LIMIT 1")
CODE=$($DB -c "SELECT code FROM community_invite WHERE community_id = $CIRCLE AND kind = 'family' LIMIT 1")
login staff 01500000001 bloodride123
login rider 01900000001 "$PASS"

new_request() {  # new_request <name> -> prints request id
  local f="$JAR/slip-$RANDOM.png"; slip "$f"
  curl -fsS -X POST "$API/api/requests" \
    -F hospital_id=1 -F "full_name=$1" -F "phone=018$(( RANDOM % 90000000 + 10000000 ))" \
    -F blood_group=AB- -F bags_needed=1 -F urgency=urgent \
    -F needed_by="$(date -d '+6 hours' +%Y-%m-%dT%H:%M)" \
    -F community_id="$CIRCLE" -F community_code="$CODE" -F "slip=@$f;type=image/png" | j "['request_id']"
}

drive_to_donor_accepts() {  # approve, then the first alerted donor says yes; prints donor phone
  local rid=$1
  curl -fsS -b "$JAR/staff" -X POST "$API/api/staff/requests/$rid/approve" > /dev/null
  local donor=$($DB -c "SELECT a.donor_id FROM donor_alert a
                         WHERE a.request_id = $rid AND a.round_no > 0
                           AND NOT EXISTS (SELECT 1 FROM mission m WHERE m.donor_id = a.donor_id
                                 AND m.status NOT IN ('completed','cancelled','failed_screening'))
                         ORDER BY a.distance_km LIMIT 1")
  local phone=$($DB -c "SELECT phone FROM app_user WHERE user_id = $donor")
  # the two named demo donors use the demo password; the 3,000 seeded ones use the sprint one
  case "$phone" in
    018000000*) login "d$rid" "$phone" bloodride123 ;;
    *)          login "d$rid" "$phone" "$PASS" ;;
  esac
  curl -fsS -b "$JAR/d$rid" -X POST "$API/api/alerts/$rid/accept" -H 'Content-Type: application/json' -d '{}' > /dev/null
  echo "$phone"
}


free_rider() {  # a rider with no active trip, so one rider is never in two places
  $DB -c "SELECT u.phone FROM rider r JOIN app_user u ON u.user_id = r.user_id
           WHERE r.on_duty AND NOT EXISTS (SELECT 1 FROM mission m WHERE m.rider_id = r.user_id
             AND m.status NOT IN ('completed','cancelled','failed_screening')) LIMIT 1"
}

ride_to_counter() {  # ride_to_counter <mission_id>: take it, checklist, pickup, staff arrival
  local mid=$1 phone
  phone=$(free_rider)
  [ -n "$phone" ] || { echo "  every seeded rider is busy; finish a trip first" >&2; exit 1; }
  login "r$mid" "$phone" "$PASS"
  curl -fsS -b "$JAR/r$mid" -X POST "$API/api/rider/trips/$mid/accept" > /dev/null
  curl -fsS -b "$JAR/r$mid" -X POST "$API/api/rider/trips/$mid/checklist" -H 'Content-Type: application/json' \
    -d '{"helmet":true,"phone_charged":true}' > /dev/null
  local pcode
  pcode=$($DB -c "SELECT pickup_code FROM mission WHERE mission_id = $mid")
  curl -fsS -b "$JAR/r$mid" -X POST "$API/api/rider/trips/$mid/pickup" -H 'Content-Type: application/json' \
    -d "{\"code\":\"$pcode\"}" > /dev/null
  curl -fsS -b "$JAR/staff" -X POST "$API/api/staff/missions/$mid/arrival" -H 'Content-Type: application/json' \
    -d "{\"code\":\"$($DB -c "SELECT arrival_code FROM mission WHERE mission_id = $mid")\"}" > /dev/null
  echo "$JAR/r$mid"                      # the caller gets this rider's cookie jar back
}

mission_of() { $DB -c "SELECT mission_id FROM mission WHERE request_id = $1 LIMIT 1"; }

echo "1) a donor said yes and no rider has taken the trip"
R1=$(new_request "Demo Patient One"); P1=$(drive_to_donor_accepts "$R1")
$DB -qc "UPDATE mission SET created_at = now() - interval '6 minutes' WHERE request_id = $R1"
say "request $R1, donor $P1, waiting for a rider"

echo "2) a rider took it, picked the donor up, and the counter confirmed the arrival"
R2=$(new_request "Demo Patient Two"); P2=$(drive_to_donor_accepts "$R2")
M2=$(mission_of "$R2"); J2=$(ride_to_counter "$M2")
say "request $R2, mission $M2 at the counter"

echo "3) the bag was taken two minutes ago, so the ride home is still locked"
R3=$(new_request "Demo Patient Three"); P3=$(drive_to_donor_accepts "$R3")
M3=$(mission_of "$R3"); J3=$(ride_to_counter "$M3")
curl -fsS -b "$JAR/staff" -X POST "$API/api/staff/missions/$M3/outcome" -H 'Content-Type: application/json' \
  -d '{"outcome":"donated"}' > /dev/null
say "request $R3, mission $M3 resting"

echo "4) the rest is over and the way home is unlocked"
R4=$(new_request "Demo Patient Four"); P4=$(drive_to_donor_accepts "$R4")
M4=$(mission_of "$R4"); J4=$(ride_to_counter "$M4")
curl -fsS -b "$JAR/staff" -X POST "$API/api/staff/missions/$M4/outcome" -H 'Content-Type: application/json' \
  -d '{"outcome":"donated"}' > /dev/null
$DB -qc "UPDATE mission SET donated_at = now() - interval '21 minutes' WHERE mission_id = $M4"
curl -fsS -b "$J4" -X POST "$API/api/rider/trips/$M4/return" > /dev/null
say "request $R4, mission $M4 on the way home"

echo
say "Now open: /staff (counter), /ops (attention), /rider (one open trip, one to take home)"
say "Donor phones: $P1 $P2 $P3 $P4 (password $PASS)"
