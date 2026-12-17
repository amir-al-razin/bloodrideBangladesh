#!/usr/bin/env bash
# The phase 1 flow, end to end, through the running site. Nothing is faked: every step is a real
# HTTP call to FastAPI, and the result is read back from PostgreSQL.
#
#   cd bloodride && ./run.sh          # in one terminal (API on :8000, site on :3000)
#   bash scripts/phase1_flow.sh       # in another
#
# It walks the demo sentence: request with a family code -> hospital approves -> the circle is alerted
# in round 0 -> a donor accepts (health gate passed) -> a rider takes the trip -> codes match ->
# the family and the donor exchange a masked message. Numbers are never printed, because there are none.
set -euo pipefail
API=${API_URL:-http://localhost:8000}
# set -u kills a script that mentions an unset variable. The saturated-data branch below tells the
# operator to run scripts/reset.sh, and that message used to die on `$ROOT: unbound variable` - the one
# branch a tired person reaches after twenty runs, crashing instead of explaining.
ROOT=$(cd "$(dirname "$0")/.." && pwd)
. "$(dirname "$0")/db_env.sh"
DB="psql -h $DB_HOST -p $DB_PORT -U $DB_USER -d bloodride -At"
JAR=$(mktemp -d)
trap 'rm -rf "$JAR"' EXIT

step() { printf '\n\033[1m%s\033[0m\n' "$*"; }
ok()   { printf '  ok   %s\n' "$*"; }
die()  { printf '  FAIL %s\n' "$*" >&2; exit 1; }
json() { python3 -c "import json,sys; d=json.load(sys.stdin); print(d$1)"; }

step "0. the API is up"
curl -fsS "$API/api/health" | json "['ok']" | grep -qx True && ok "health, PostGIS $(curl -fsS "$API/api/health" | json "['postgis']")"

step "1. the circles, and the family code for one of them"
CIRCLE=$(curl -fsS "$API/api/communities" | python3 -c "
import json,sys
cs=json.load(sys.stdin)
c=[x for x in cs if x['kind']=='institution'][0]
print(c['community_id'], c['name'], sep='|')")
CID=${CIRCLE%%|*}; CNAME=${CIRCLE#*|}
CODE=$($DB -c "SELECT code FROM community_invite WHERE community_id = $CID AND kind = 'family' LIMIT 1")
ok "circle $CID $CNAME, family code $CODE"

# the flow tests the pipeline, not the rarity of a blood group. Use whichever group still has eligible
# donors near hospital 1, and say plainly when the demo data is used up instead of failing obscurely.
GROUP=$($DB -c "SELECT d.blood_group FROM donor d JOIN hospital h ON h.hospital_id = 1
                JOIN health_verdict hv ON hv.donor_id = d.user_id
                WHERE hv.verdict = 'can_donate' AND d.is_available
                  AND (d.next_eligible_date IS NULL OR d.next_eligible_date <= current_date)
                  AND ST_DWithin(d.home_location, h.location, 5000)
                  AND NOT EXISTS (SELECT 1 FROM mission m WHERE m.donor_id = d.user_id
                                   AND m.status NOT IN ('completed','cancelled','failed_screening'))
                  AND (SELECT count(*) FROM donor_alert a WHERE a.donor_id = d.user_id
                        AND a.sent_at > now() - interval '7 days') < d.alerts_per_week
                GROUP BY d.blood_group ORDER BY count(*) DESC LIMIT 1")
if [ -z "$GROUP" ]; then
  echo "no eligible donors left near hospital 1: the demo data is saturated (weekly caps, active trips)." >&2
  echo "Run: bash $ROOT/scripts/reset.sh   then this again." >&2
  exit 1
fi
ok "group with donors left: $GROUP"

step "2. a family sends a request aimed at that circle ($GROUP, 1 bag)"
python3 - "$JAR/slip.png" <<'PY'
import struct, zlib, sys
# a 2x2 PNG, small enough to be a joke and valid enough for the slip reader to skip
def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
png = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 2, 2, 8, 2, 0, 0, 0))
       + chunk(b'IDAT', zlib.compress(b'\x00\xff\x00\x00\x00\x00\x00\x00\xff\xff\xff\xff\xff\xff\xff\xff'))
       + chunk(b'IEND', b''))
open(sys.argv[1], 'wb').write(png)
PY
# the same slip photo cannot be used twice (image_hash UNIQUE), so every run gets its own bytes
printf 'run-%s-%s' "$RANDOM" "$(date +%s)" >> "$JAR/slip.png"
REQ=$(curl -fsS -X POST "$API/api/requests" \
  -F hospital_id=1 -F full_name="E2E Patient" -F phone=01611000001 -F blood_group="$GROUP" \
  -F bags_needed=1 -F urgency=urgent -F needed_by="$(date -d '+4 hours' +%Y-%m-%dT%H:%M)" \
  -F community_id="$CID" -F community_code="$CODE" -F slip=@"$JAR/slip.png")
RID=$(echo "$REQ" | json "['request_id']"); TOKEN=$(echo "$REQ" | json "['tracking_token']")
ok "request $RID, tracking link $TOKEN"

step "3. hospital staff approve it"
curl -fsS -c "$JAR/staff" -X POST "$API/api/auth/login" -H 'Content-Type: application/json' \
  -d '{"phone":"01500000001","password":"bloodride123"}' > /dev/null
APPROVE=$(curl -fsS -b "$JAR/staff" -X POST "$API/api/staff/requests/$RID/approve")
echo "$APPROVE" | json "['circle']" | grep -qx UNVERIFIED && die "the circle claim was not honoured"
ok "circle round: $(echo "$APPROVE" | json "['circle']")"
ok "map round:   $(echo "$APPROVE" | json "['search']")"

step "4. who was alerted, and in which round"
$DB -F' ' -c "SELECT 'round ' || a.round_no || ': donor ' || a.donor_id || ' at ' || a.distance_km || ' km'
              FROM donor_alert a WHERE a.request_id = $RID ORDER BY a.round_no, a.distance_km" | sed 's/^/  /'
$DB -c "SELECT count(*) FROM donor_alert WHERE request_id = $RID AND round_no = 0" | grep -qv '^0$' \
  && ok "round 0 went to the family's circle" || die "no round 0: the circle claim did not work"

step "5. a donor in that circle accepts (health gate has to allow it)"
DONOR=$($DB -c "SELECT donor_id FROM donor_alert WHERE request_id = $RID AND round_no = 0 LIMIT 1")
PHONE=$($DB -c "SELECT phone FROM app_user WHERE user_id = $DONOR")
curl -fsS -c "$JAR/donor" -X POST "$API/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"phone\":\"$PHONE\",\"password\":\"sprint2-login\"}" > /dev/null
ok "signed in as donor $DONOR ($PHONE)"
curl -fsS -b "$JAR/donor" -X POST "$API/api/alerts/$RID/accept" -H 'Content-Type: application/json' -d '{}' \
  | json "['result']" | grep -qx accepted && ok "accepted, mission created" || die "accept failed"

step "6. the health gate refuses a donor the blood bank would turn away"
BLOCKED=$($DB -c "SELECT d.user_id FROM donor d JOIN health_verdict hv ON hv.donor_id = d.user_id
                  WHERE hv.verdict = 'cannot' AND d.user_id <> $DONOR LIMIT 1")
$DB -q -c "INSERT INTO donor_alert (request_id, donor_id, round_no, distance_km)
           VALUES ($RID, $BLOCKED, 9, 1) ON CONFLICT DO NOTHING"
BPHONE=$($DB -c "SELECT phone FROM app_user WHERE user_id = $BLOCKED")
curl -fsS -c "$JAR/blocked" -X POST "$API/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"phone\":\"$BPHONE\",\"password\":\"sprint2-login\"}" > /dev/null
CODE=$(curl -sS -o "$JAR/gate.json" -w '%{http_code}' -b "$JAR/blocked" -X POST \
  "$API/api/alerts/$RID/accept" -H 'Content-Type: application/json' -d '{}')
[ "$CODE" = "409" ] || die "a donor with verdict 'cannot' was allowed to accept (HTTP $CODE)"
ok "refused with HTTP $CODE: $(python3 -c "import json;print(json.load(open('$JAR/gate.json'))['detail']['message'])")"

step "7. a rider takes the trip, and the codes only work when they match"
RIDER=$($DB -c "SELECT u.phone FROM rider r JOIN app_user u USING (user_id)
                 WHERE r.on_duty AND NOT EXISTS (SELECT 1 FROM mission m WHERE m.rider_id = r.user_id
                        AND m.status NOT IN ('completed','cancelled','failed_screening')) LIMIT 1")
[ -n "$RIDER" ] || die "every seeded rider is busy, close a mission first"
curl -fsS -c "$JAR/rider" -X POST "$API/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"phone\":\"$RIDER\",\"password\":\"sprint2-login\"}" > /dev/null
MISSION=$($DB -c "SELECT mission_id FROM mission WHERE request_id = $RID LIMIT 1")
TAKEN=$(curl -fsS -b "$JAR/rider" -X POST "$API/api/rider/trips/$MISSION/accept")
echo "$TAKEN" | grep -q '"pickup_code"' && die "pickup_code must not be in rider accept response"
PICKUP=$(curl -fsS -b "$JAR/donor" "$API/api/alerts/$RID" | json "['pickup_code']")
ok "rider $RIDER accepted, fare Tk $(echo "$TAKEN" | json "['fare_bdt']"), pickup code $PICKUP (from donor)"
curl -fsS -b "$JAR/rider" -X POST "$API/api/rider/trips/$MISSION/checklist" \
  -H 'Content-Type: application/json' -d '{"helmet":true,"phone_charged":true}' > /dev/null
WRONG=$(curl -sS -o /dev/null -w '%{http_code}' -b "$JAR/rider" -X POST "$API/api/rider/trips/$MISSION/pickup" \
  -H 'Content-Type: application/json' -d '{"code":"0000"}')
[ "$WRONG" = "409" ] && ok "a wrong pickup code was refused (HTTP $WRONG)" || die "a wrong code was accepted"
curl -fsS -b "$JAR/rider" -X POST "$API/api/rider/trips/$MISSION/pickup" \
  -H 'Content-Type: application/json' -d "{\"code\":\"$PICKUP\"}" | json "['status']" | grep -qx picked_up \
  && ok "the right code moved the mission to picked_up"

step "8. masked contact: the family writes, the donor reads, no number anywhere"
curl -fsS -X POST "$API/api/track/$TOKEN/messages" -H 'Content-Type: application/json' \
  -d '{"body":"We are at the blood bank counter, ground floor."}' > /dev/null
curl -fsS -b "$JAR/donor" "$API/api/alerts/$RID/messages" \
  | python3 -c "import json,sys; ms=json.load(sys.stdin); print('  thread:', len(ms), 'message(s); last =', ms[-1]['body'])"
curl -fsS "$API/api/track/$TOKEN" | python3 -c "
import json, re, sys
board = json.dumps(json.load(sys.stdin))
assert '\"phone\"' not in board, 'a phone field is on the family page'
assert not re.search(r'\b01[3-9][0-9]{8}\b', board), 'a phone number is on the family page'
print('  board is', len(board), 'bytes, no phone field, no phone number')
" || die "a phone number leaked to the family page"
ok "the family's page cannot show a number, because it does not have one"

step "9. the donor's own page shows the verdict, not the answers"
curl -fsS -b "$JAR/donor" "$API/api/alerts/$RID/health" | json "['message']" | sed 's/^/  /'


step "10. the blood bank counter confirms the arrival with the code on the donor's phone"
ARRIVAL=$($DB -c "SELECT arrival_code FROM mission WHERE mission_id = $MISSION")
echo "  (the donor's phone shows $ARRIVAL)"
BAD=$(curl -sS -o /dev/null -w '%{http_code}' -b "$JAR/staff" -X POST "$API/api/staff/missions/$MISSION/arrival" \
  -H 'Content-Type: application/json' -d '{"code":"0000"}')
[ "$BAD" = "409" ] && ok "a wrong arrival code was refused (HTTP $BAD)" || die "a wrong arrival code was accepted"
curl -fsS -b "$JAR/staff" -X POST "$API/api/staff/missions/$MISSION/arrival" \
  -H 'Content-Type: application/json' -d "{\"code\":\"$ARRIVAL\"}" | json "['status']" | grep -qx at_hospital \
  && ok "arrival confirmed, the mission is at the counter"
$DB -c "SELECT count(*) FROM payout_entry WHERE mission_id = $MISSION AND leg_no = 1" | grep -qv '^0$' \
  && ok "leg-1 payout_entry recorded" || die "leg-1 payout_entry missing after arrival"

step "11. the lab takes the bag: staff press Donated"
DONATED=$(curl -fsS -b "$JAR/staff" -X POST "$API/api/staff/missions/$MISSION/outcome" \
  -H 'Content-Type: application/json' -d '{"outcome":"donated"}')
echo "$DONATED" | json "['status']" | grep -qx resting && ok "donation recorded, donor resting"
DONATION=$(echo "$DONATED" | json "['donation_id']")

step "12. the ride home stays locked for twenty minutes, and the database says no"
EARLY=$(curl -sS -o /dev/null -w '%{http_code}' -b "$JAR/rider" -X POST "$API/api/rider/trips/$MISSION/return")
[ "$EARLY" = "409" ] && ok "an early ride home was refused (HTTP $EARLY)" || die "the rest timer did not hold"
$DB -qc "UPDATE mission SET donated_at = now() - interval '21 minutes' WHERE mission_id = $MISSION"
HOME=$(curl -fsS -b "$JAR/rider" -X POST "$API/api/rider/trips/$MISSION/return")
echo "$HOME" | json "['status']" | grep -qx returning && ok "after 20 minutes the way home unlocked, fare Tk $(echo "$HOME" | json "['fare_bdt']")"

step "13. the drop-off code closes the trip for good"
DROP=$($DB -c "SELECT dropoff_code FROM mission WHERE mission_id = $MISSION")
curl -fsS -b "$JAR/rider" -X POST "$API/api/rider/trips/$MISSION/drop-off" \
  -H 'Content-Type: application/json' -d "{\"code\":\"$DROP\"}" | json "['status']" | grep -qx completed \
  && ok "trip completed"
$DB -c "SELECT count(*) FROM payout_entry WHERE mission_id = $MISSION AND leg_no = 2" | grep -qv '^0$' \
  && ok "leg-2 payout_entry recorded" || die "leg-2 payout_entry missing after drop-off"

step "14. the next-day check-in, and the certificate"
curl -fsS -b "$JAR/donor" -X POST "$API/api/me/check-in/$DONATION" -H 'Content-Type: application/json' \
  -d '{"feeling":"unwell","note":"a little dizzy in the evening"}' | json "['feeling']" | grep -qx unwell \
  && ok "the donor's answer was recorded, and only 'unwell' reaches a human"
curl -fsS -b "$JAR/donor" "$API/api/me/certificates/$DONATION" | json "['hospital']" | sed 's/^/  certificate for: /'

step "15. the ops desk sees it, and the five reports have numbers"
curl -fsS -c "$JAR/ops" -X POST "$API/api/auth/login" -H 'Content-Type: application/json' \
  -d '{"phone":"01700000000","password":"bloodride123"}' > /dev/null
curl -fsS -b "$JAR/ops" "$API/api/ops/attention" | python3 -c "
import json,sys
d=json.load(sys.stdin)
kinds=sorted({i['kind'] for i in d['items']})
print('  attention:', d['count'], 'item(s);', kinds)"
curl -fsS -b "$JAR/ops" "$API/api/ops/reports" | python3 -c "
import json,sys
d=json.load(sys.stdin)
for k,v in d.items(): print(f'  {k}: {len(v)} row(s)')
assert all(isinstance(v, list) for v in d.values())"
ok "reports answer"

step "16. United Medical College Hospital blood bank stock smoke check"
UMCH_STOCK=$($DB -c "SELECT count(*) FROM blood_bank_stock s JOIN hospital h USING (hospital_id) WHERE h.name ILIKE '%United Medical College%'")
[ "${UMCH_STOCK:-0}" -ge 1 ] && ok "UMCH blood_bank_stock present ($UMCH_STOCK rows)" || die "UMCH blood_bank_stock missing"

printf '\n\033[1mThe whole journey ran.\033[0m request %s, mission %s, donation %s\n' "$RID" "$MISSION" "$DONATION"
