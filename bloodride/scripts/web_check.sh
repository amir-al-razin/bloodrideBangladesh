#!/usr/bin/env bash
# Walks every page of the website in a real browser and fails on a missing marker or a console error.
#   bash scripts/web_check.sh            (needs the API and the website running: ./run.sh)
#   bash scripts/web_check.sh --shots    (also saves a screenshot per page to docs/evidence/)
#
# This exists because "I looked at it" is not a test. Every page here is opened as a real user would:
# signed out, or signed in as that role, with the marker that proves the page actually rendered.
#
# Every check here is expected to run. A page that quietly drops out of the walk (because the demo data
# has no trip in hand, say) is not a smaller green run, it is a gate with a hole in it, so the script
# counts its checks and exits non-zero when fewer than EXPECTED_CHECKS ran.
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
BASE=${WEB_URL:-http://localhost:3000}
API=${API_URL:-http://localhost:8000}
SHOTS=0; [ "${1:-}" = "--shots" ] && SHOTS=1
. "$(dirname "$0")/db_env.sh"
PSQL="psql -h $DB_HOST -p $DB_PORT -U $DB_USER -d bloodride -Atc"
FAILED=0
PASSED=0

say() { printf '%-28s %s\n' "$1" "$2"; }
fail() { say "$1" "FAIL: $2"; FAILED=$((FAILED+1)); }
pass() { say "$1" "ok"; PASSED=$((PASSED+1)); }

# --- a session per role, so pages are opened as the right person ----------------------------
login() {  # login <session> <url> <phone> <password>
  local s=$1 url=$2 phone=$3 pw=$4
  agent-browser open "$url" --session "$s" >/dev/null 2>&1
  sleep 2
  local snap mobile pword button
  snap=$(agent-browser snapshot -i --session "$s" 2>&1)
  mobile=$(echo "$snap" | grep -o 'textbox "Mobile number" \[required, ref=e[0-9]*' | grep -o 'e[0-9]*$' | head -1)
  pword=$(echo "$snap" | grep -o 'textbox "Password[^"]*" \[required, ref=e[0-9]*' | grep -o 'e[0-9]*$' | head -1)
  button=$(echo "$snap" | grep -o 'button "Sign in" \[ref=e[0-9]*' | grep -o 'e[0-9]*$' | head -1)
  [ -z "$mobile" ] && return 0            # already signed in
  agent-browser fill "@$mobile" "$phone" --session "$s" >/dev/null 2>&1
  agent-browser fill "@$pword" "$pw" --session "$s" >/dev/null 2>&1
  agent-browser click "@$button" --session "$s" >/dev/null 2>&1
  sleep 3
}

check() {  # check <label> <session> <path> <marker>
  local label=$1 s=$2 path=$3 marker=$4
  agent-browser open "$BASE$path" --session "$s" >/dev/null 2>&1
  sleep 3
  local body errors
  body=$(agent-browser get text body --session "$s" 2>&1)
  errors=$(agent-browser console --session "$s" 2>&1 | grep -icE "\[error\]|uncaught" || true)
  if [ "$SHOTS" = "1" ]; then
    agent-browser screenshot --session "$s" "$ROOT/../docs/evidence/web-$(echo "$label" | tr ' /' '--').png" >/dev/null 2>&1
  fi
  if ! echo "$body" | grep -qi -- "$marker"; then fail "$label" "no '$marker'"; return; fi
  if [ "${errors:-0}" -gt 0 ]; then fail "$label" "$errors console error(s)"; return; fi
  pass "$label"
}

# --- the data the checks need ---------------------------------------------------------------
EXPECTED_CHECKS=17     # the page walk below, exactly: keep this number honest when you add a page
TOKEN=$($PSQL "SELECT tracking_token FROM blood_request WHERE status = 'filled' AND fulfilled_from_stock_at IS NULL ORDER BY request_id DESC LIMIT 1")
DONATION=$($PSQL "SELECT max(donation_id) FROM v_certificate")
if [ -z "$TOKEN" ] || [ -z "$DONATION" ]; then
  echo "  (no filled request or certificate yet; running phase1_flow.sh to seed one)"
  bash "$ROOT/scripts/phase1_flow.sh" >/dev/null
  TOKEN=$($PSQL "SELECT tracking_token FROM blood_request WHERE status = 'filled' AND fulfilled_from_stock_at IS NULL ORDER BY request_id DESC LIMIT 1")
  DONATION=$($PSQL "SELECT max(donation_id) FROM v_certificate")
fi
[ -n "$TOKEN" ] || { echo "FAIL: still no filled tracking_token after phase1_flow.sh" >&2; exit 1; }
[ -n "$DONATION" ] || { echo "FAIL: still no donation_id in v_certificate after phase1_flow.sh" >&2; exit 1; }
REQUEST=$($PSQL "SELECT request_id FROM blood_request WHERE status = 'filled' AND fulfilled_from_stock_at IS NULL ORDER BY request_id DESC LIMIT 1")
DONOR_PHONE=$($PSQL "SELECT u.phone FROM donor_alert a JOIN app_user u ON u.user_id = a.donor_id
                      WHERE a.request_id = $REQUEST AND a.response = 'accepted' LIMIT 1")
HOSPITAL=$($PSQL "SELECT hospital_id FROM hospital ORDER BY hospital_id LIMIT 1")
# a trip in hand, so the map has something real to draw. One query for the pair: two queries with the
# same ORDER BY can disagree if a mission is added between them, and then the check posts a position for
# one rider and looks at another rider's request.
PAIR=$($PSQL "SELECT r.tracking_token || '|' || u.phone FROM mission m
                JOIN blood_request r USING (request_id)
                JOIN app_user u ON u.user_id = m.rider_id
               WHERE m.rider_id IS NOT NULL
                 AND m.status IN ('en_route', 'at_hospital', 'resting', 'returning')
               ORDER BY m.mission_id DESC LIMIT 1")
LIVE=${PAIR%%|*}
LIVE_RIDER=${PAIR#*|}

# A trip in hand is what the map check draws a dot on. Rather than silently dropping that check (the
# "14 passed" that looked exactly like a full run), make one: demo_state.sh drives four requests to four
# points of the journey and is safe to run twice.
if [ -z "${LIVE_RIDER:-}" ]; then
  echo "  (no trip in hand; running demo_state.sh so the map has a rider to draw)"
  bash "$ROOT/scripts/demo_state.sh" >/dev/null 2>&1 || true
  PAIR=$($PSQL "SELECT r.tracking_token || '|' || u.phone FROM mission m
                  JOIN blood_request r USING (request_id)
                  JOIN app_user u ON u.user_id = m.rider_id
                 WHERE m.rider_id IS NOT NULL
                   AND m.status IN ('en_route', 'at_hospital', 'resting', 'returning')
                 ORDER BY m.mission_id DESC LIMIT 1")
  LIVE=${PAIR%%|*}
  LIVE_RIDER=${PAIR#*|}
fi

echo "== website: every page, as the person who uses it"
check "home"                web-home   "/"                        "What do you need"
check "system flow"         web-home   "/flow"                    "How BloodRide BD works"
check "request form"        web-home   "/request"                 "Doctor’s slip"
check "questions"           web-home   "/faq"                     "Is my phone number shown to anyone"
check "qr posters"          web-home   "/posters"                 "poster"
[ -n "$HOSPITAL" ] && check "one hospital poster" web-home "/poster/$HOSPITAL" "Scan here"

[ -n "$TOKEN" ] && check "family tracking"  web-fam "/track/$TOKEN"  "YOUR DONOR"

# put a fresh position on the rider's record, so the map has a dot to draw and the check is not a
# question about the clock
probe() {  # probe <session> <path> <marker> -> 0 when the page already renders; prints nothing
  local s=$1 path=$2 marker=$3
  agent-browser open "$BASE$path" --session "$s" >/dev/null 2>&1
  sleep 3
  agent-browser get text body --session "$s" 2>&1 | grep -qi -- "$marker"
}

if [ -n "${LIVE_RIDER:-}" ]; then
  curl -sS -c /tmp/br-rider.jar -X POST "$API/api/auth/login" -H 'Content-Type: application/json' \
    -d "{\"phone\":\"$LIVE_RIDER\",\"password\":\"sprint2-login\"}" >/dev/null
  curl -sS -b /tmp/br-rider.jar -X POST "$API/api/rider/me/location" -H 'Content-Type: application/json' \
    -d '{"lat":23.7391,"lng":90.3948}' >/dev/null
  # The first paint can beat the position fetch. A warm-up attempt keeps that from turning into a
  # counted failure that a later success never clears (the old retry left FAILED at 1 forever), and it
  # never hides a real one: only the final check counts, and only a final failure is red.
  probe web-fam "/track/$LIVE" "Your rider was seen" || sleep 2
  check "family map" web-fam "/track/$LIVE" "Your rider was seen"
else
  fail "family map" "no trip in hand, so nothing to draw (run: bash scripts/demo_state.sh)"
fi

login web-staff  "$BASE/staff"  01500000001 bloodride123
check "staff approvals"     web-staff  "/staff"                   "At the counter"

login web-ops    "$BASE/ops"    01700000000 bloodride123
check "ops desk"            web-ops    "/ops"                     "The five reports"
check "ops calls"           web-ops    "/ops"                     "Calls to make"
# the page the team watches during a pilot. Nobody had ever opened it in an automated check.
check "admin dashboard"     web-ops    "/admin"                   "team view"

# The two demo donors (018...) use the demo password; the 3,000 bulk donors use the sprint-2 one (db/seed.sql).
DONOR_PHONE=${DONOR_PHONE:-01800000001}
case "$DONOR_PHONE" in 018*) DONOR_PW=bloodride123 ;; *) DONOR_PW=sprint2-login ;; esac
login web-donor  "$BASE/staff"  "$DONOR_PHONE" "$DONOR_PW"
check "donor page"          web-donor  "/donor"                   "Available for alerts"
if [ -n "$REQUEST" ]; then
  check "donor alert"       web-donor  "/alert/$REQUEST"  "All my requests"
else
  fail "donor alert" "no filled request to open (run: bash scripts/phase1_flow.sh)"
fi
# A certificate is only shown to the donor who gave it, so open it as that donor, not as the one above.
if [ -n "$DONATION" ]; then
  CERT_PHONE=$($PSQL "SELECT u.phone FROM donation d JOIN app_user u ON u.user_id = d.donor_id WHERE d.donation_id = $DONATION")
  case "$CERT_PHONE" in 018*) CERT_PW=bloodride123 ;; *) CERT_PW=sprint2-login ;; esac
  login web-cert "$BASE/staff" "$CERT_PHONE" "$CERT_PW"
  check "certificate"  web-cert  "/certificate/$DONATION" "Certificate of donation"
fi

login web-leader "$BASE/leader" 01750000001 bloodride123
check "leader console"      web-leader "/leader"                  "Invite codes"

login web-rider  "$BASE/rider"  01900000001 sprint2-login
check "rider console"       web-rider  "/rider"                   "Trips near you"

echo
echo "$PASSED page checks passed, $FAILED failed"
[ "$FAILED" -eq 0 ] || exit 1
if [ "$PASSED" -lt "$EXPECTED_CHECKS" ]; then
  echo "expected $EXPECTED_CHECKS page checks, only $PASSED ran." >&2
  echo "A shrunken walk is not a green gate: find the check that dropped out, do not lower this number." >&2
  exit 1
fi

# The transport, measured rather than assumed: this is the number docs/DECISIONS.md promises.
echo
echo "== live updates: how long a rider's position takes to reach the family board"
if DB_HOST="$DB_HOST" DB_PORT="$DB_PORT" DB_USER="$DB_USER" \
   python3 "$ROOT/scripts/realtime_check.py" "$API"; then
  pass "live updates"
else
  fail "live updates" "realtime_check.py did not see an event (run: bash scripts/demo_state.sh)"
fi
echo
echo "$PASSED checks passed, $FAILED failed"
[ "$FAILED" -eq 0 ] || exit 1
