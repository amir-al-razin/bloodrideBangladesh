#!/usr/bin/env bash
# Walks every page of the website in a real browser and fails on a missing marker or a console error.
#   bash scripts/web_check.sh            (needs the API and the website running: ./run.sh)
#   bash scripts/web_check.sh --shots    (also saves a screenshot per page to docs/evidence/)
#
# This exists because "I looked at it" is not a test. Every page here is opened as a real user would:
# signed out, or signed in as that role, with the marker that proves the page actually rendered.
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

echo "== website: every page, as the person who uses it"
check "home"                web-home   "/"                        "What do you need"
check "system flow"         web-home   "/flow"                    "How BloodRide BD works"
check "request form"        web-home   "/request"                 "Doctor’s slip"
check "questions"           web-home   "/faq"                     "Is my phone number shown to anyone"
check "qr posters"          web-home   "/posters"                 "poster"

[ -n "$TOKEN" ] && check "family tracking"  web-fam "/track/$TOKEN"  "YOUR DONOR"

# put a fresh position on the rider's record, so the map has a dot to draw and the check is not a
# question about the clock
if [ -n "${LIVE_RIDER:-}" ]; then
  curl -sS -c /tmp/br-rider.jar -X POST "$API/api/auth/login" -H 'Content-Type: application/json' \
    -d "{\"phone\":\"$LIVE_RIDER\",\"password\":\"sprint2-login\"}" >/dev/null
  curl -sS -b /tmp/br-rider.jar -X POST "$API/api/rider/me/location" -H 'Content-Type: application/json' \
    -d '{"lat":23.7391,"lng":90.3948}' >/dev/null
  # the dot is only drawn for a position under five minutes old, so post it right here and retry once
  check "family map" web-fam "/track/$LIVE" "Your rider was seen" \
    || check "family map (second attempt)" web-fam "/track/$LIVE" "Your rider was seen"
fi

login web-staff  "$BASE/staff"  01500000001 bloodride123
check "staff approvals"     web-staff  "/staff"                   "At the counter"

login web-ops    "$BASE/ops"    01700000000 bloodride123
check "ops desk"            web-ops    "/ops"                     "The five reports"
check "ops calls"           web-ops    "/ops"                     "Calls to make"

# The two demo donors (018...) use the demo password; the 3,000 bulk donors use the sprint-2 one (db/seed.sql).
DONOR_PHONE=${DONOR_PHONE:-01800000001}
case "$DONOR_PHONE" in 018*) DONOR_PW=bloodride123 ;; *) DONOR_PW=sprint2-login ;; esac
login web-donor  "$BASE/staff"  "$DONOR_PHONE" "$DONOR_PW"
check "donor page"          web-donor  "/donor"                   "Available for alerts"
[ -n "$REQUEST" ] && check "donor alert"   web-donor  "/alert/$REQUEST"  "All my requests"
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
echo "$PASSED passed, $FAILED failed"
[ "$FAILED" -eq 0 ] || exit 1
