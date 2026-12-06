#!/usr/bin/env bash
# Moves the rider's dot without a phone, for a demo on a laptop.
#   bash scripts/simulate_rider.sh --walk            eight steps toward the hospital, 8 s apart
#   bash scripts/simulate_rider.sh 23.744 90.390     one position
#
# It posts through the same endpoint the app uses, so the server-side rules are the same: the rider must
# be on an open trip, and the family only sees a dot younger than five minutes.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
API=${API_URL:-http://localhost:8000}
. "$ROOT/scripts/db_env.sh"
PSQL="psql -h $DB_HOST -p $DB_PORT -U $DB_USER -d bloodride -Atc"

PAIR=$($PSQL "SELECT r.tracking_token || '|' || u.phone || '|' || round(ST_Y(h.location::geometry)::numeric,5)
                    || '|' || round(ST_X(h.location::geometry)::numeric,5)
                FROM mission m JOIN blood_request r USING (request_id) JOIN hospital h USING (hospital_id)
                JOIN app_user u ON u.user_id = m.rider_id
               WHERE m.rider_id IS NOT NULL AND m.status IN ('en_route','at_hospital','resting','returning')
               ORDER BY m.mission_id DESC LIMIT 1")
[ -n "$PAIR" ] || { echo "no trip with a rider right now. Run: bash scripts/demo_state.sh" >&2; exit 1; }
TOKEN=${PAIR%%|*}; rest=${PAIR#*|}; PHONE=${rest%%|*}; rest=${rest#*|}
H_LAT=${rest%%|*}; H_LNG=${rest##*|}

JAR=$(mktemp); trap 'rm -f "$JAR"' EXIT
curl -sS --max-time 5 -c "$JAR" -X POST "$API/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"phone\":\"$PHONE\",\"password\":\"sprint2-login\"}" > /dev/null

post() {
  curl -sS --max-time 5 -b "$JAR" -X POST "$API/api/rider/me/location" -H 'Content-Type: application/json' \
    -d "{\"lat\":$1,\"lng\":$2}" > /dev/null
  printf '  rider at %.5f, %.5f\n' "$1" "$2"
}

echo "family page: http://localhost:3001/track/$TOKEN"
if [ "${1:-}" = "--walk" ]; then
  # start a little away from the hospital and close in, eight steps
  START_LAT=$(awk -v h="$H_LAT" 'BEGIN{print h-0.018}')
  START_LNG=$(awk -v h="$H_LNG" 'BEGIN{print h-0.012}')
  for i in $(seq 0 7); do
    post "$(awk -v s="$START_LAT" -v h="$H_LAT" -v i="$i" 'BEGIN{printf "%.5f", s+(h-s)*i/7}')" \
         "$(awk -v s="$START_LNG" -v h="$H_LNG" -v i="$i" 'BEGIN{printf "%.5f", s+(h-s)*i/7}')"
    sleep 8
  done
  echo "arrived at the hospital"
else
  post "${1:?latitude, or --walk}" "${2:?longitude}"
fi
