#!/usr/bin/env bash
# Builds the minimal pilot database: ONE hospital (UMCH), ONE verified donor, ONE vetted rider.
#
#   bash scripts/seed_pilot.sh                 # drop and rebuild the pilot database
#   bash scripts/seed_pilot.sh --check         # verify an existing pilot database, change nothing
#   bash scripts/seed_pilot.sh --keep          # rebuild but keep the data if it is already seeded
#
# It never touches the dev database (`bloodride`): the pilot lives in its own database, default
# `bloodride_pilot`, so `preflight.sh` and the demo are unaffected.
#
# Everything is overridable, because a real pilot uses real numbers and a real password:
#   PILOT_DB, PILOT_PASSWORD,
#   PILOT_DONOR_PHONE, PILOT_RIDER_PHONE, PILOT_STAFF_PHONE, PILOT_LEADER_PHONE, PILOT_OPS_PHONE,
#   PILOT_MUST_CHANGE (true to force a password change on first sign-in), PILOT_API, PILOT_WEB.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
. "$ROOT/scripts/db_env.sh"

DB=${PILOT_DB:-bloodride_pilot}
PILOT_PASSWORD=${PILOT_PASSWORD:-pilot-bloodride-2026}
PILOT_DONOR_PHONE=${PILOT_DONOR_PHONE:-01711111111}
PILOT_RIDER_PHONE=${PILOT_RIDER_PHONE:-01911111111}
PILOT_STAFF_PHONE=${PILOT_STAFF_PHONE:-01500000004}
PILOT_LEADER_PHONE=${PILOT_LEADER_PHONE:-01750000004}
PILOT_OPS_PHONE=${PILOT_OPS_PHONE:-01700000000}
PILOT_MUST_CHANGE=${PILOT_MUST_CHANGE:-false}
API_URL=${PILOT_API:-http://localhost:8000}
WEB_URL=${PILOT_WEB:-http://localhost:3000}

CHECK=0
for arg in "$@"; do
  case "$arg" in
    --check) CHECK=1 ;;
    --keep)  : ;;
    *) echo "unknown argument: $arg" >&2; exit 2 ;;
  esac
done

# A pilot database that five real people sign into with a password from a demo script is worse than no
# pilot: the donor account can accept a request, the staff account can approve slips, and every number is
# in the runbook. In production mode the password must be a real one. The lab default stays valid, because
# `bash scripts/seed_pilot.sh` on a laptop is how the pilot is rehearsed. --check changes nothing, so it
# never refuses: it is how an existing pilot is verified.
refuse_password() {  # refuse_password <value> <why>
  echo "PILOT_PASSWORD is $2: $1" >&2
  echo "  set a real one, e.g. PILOT_PASSWORD=\"$(python3 -c 'import secrets; print(secrets.token_urlsafe(12))')\" bash scripts/seed_pilot.sh" >&2
  exit 1
}
if [ "$CHECK" = "0" ]; then
  case "$PILOT_PASSWORD" in
    ""|CHANGE_ME*) refuse_password "'$PILOT_PASSWORD'" "empty or left as the template's CHANGE_ME value" ;;
  esac
  if [ "${ENVIRONMENT:-development}" = "production" ]; then
    case "$PILOT_PASSWORD" in
      pilot-bloodride-2026|bloodride123|sprint2-login|password|changeme)
        refuse_password "'$PILOT_PASSWORD'" "a demo password, and ENVIRONMENT=production" ;;
    esac
    if [ "${#PILOT_PASSWORD}" -lt 12 ]; then
      refuse_password "${#PILOT_PASSWORD} characters" "shorter than 12 characters, and ENVIRONMENT=production"
    fi
  fi
fi

psql_() { psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -v ON_ERROR_STOP=1 "$@"; }

if ! psql_ -d postgres -qc 'SELECT 1' > /dev/null 2>&1; then
  echo "no database on $DB_HOST:$DB_PORT as $DB_USER. Start it first (bloodride demo, or docker start bloodride-db)." >&2
  exit 1
fi

if [ "$CHECK" = "0" ]; then
  echo "== building $DB (no seed) and applying every migration"
  psql_ -d postgres -qc "DROP DATABASE IF EXISTS $DB WITH (FORCE)" -c "CREATE DATABASE $DB"
  bash "$ROOT/db/build.sh" "$DB" --no-seed > /dev/null
  echo "== seeding the 1-hospital / 1-donor / 1-rider pilot"
  psql_ -d "$DB" -q \
    -v pilot_password="$PILOT_PASSWORD" \
    -v donor_phone="$PILOT_DONOR_PHONE" \
    -v rider_phone="$PILOT_RIDER_PHONE" \
    -v staff_phone="$PILOT_STAFF_PHONE" \
    -v leader_phone="$PILOT_LEADER_PHONE" \
    -v ops_phone="$PILOT_OPS_PHONE" \
    -v must_change="$PILOT_MUST_CHANGE" \
    -f "$ROOT/db/pilot_seed.sql" 2>&1 | sed 's/^/   /'
else
  echo "== checking $DB (nothing is changed)"
fi

# --------------------------------------------------------------- exact counts
COUNTS=$(psql_ -d "$DB" -At -F '|' -c "
  SELECT
    (SELECT count(*) FROM hospital),
    (SELECT count(*) FROM donor),
    (SELECT count(*) FROM rider),
    (SELECT count(*) FROM hospital_staff),
    (SELECT count(*) FROM app_user WHERE account_type = 'admin'),
    (SELECT count(*) FROM app_user WHERE account_type = 'leader'),
    (SELECT count(*) FROM community),
    (SELECT count(*) FROM hospital WHERE name = 'United Medical College Hospital'),
    (SELECT count(*) FROM app_user WHERE phone = '$PILOT_DONOR_PHONE' AND phone_verified_at IS NOT NULL),
    (SELECT count(*) FROM app_user WHERE phone = '$PILOT_RIDER_PHONE' AND phone_verified_at IS NOT NULL),
    (SELECT count(*) FROM rider r JOIN app_user u USING (user_id)
      WHERE u.phone = '$PILOT_RIDER_PHONE' AND r.on_duty),
    (SELECT count(*) FROM community_invite WHERE code IN ('FAMILY-UMCH', 'JOIN-UMCH'))")

IFS='|' read -r N_HOSP N_DONOR N_RIDER N_STAFF N_ADMIN N_LEADER N_CIRCLE \
                N_UMCH N_DONOR_VERIFIED N_RIDER_VERIFIED N_RIDER_DUTY N_CODES <<< "$COUNTS"

fail=0
expect() {  # expect <label> <actual> <expected>
  if [ "$2" = "$3" ]; then
    printf '   ok    %-34s %s\n' "$1" "$2"
  else
    printf '   FAIL  %-34s got %s, expected %s\n' "$1" "$2" "$3"; fail=1
  fi
}
echo "== counts"
expect "hospital (UMCH)"        "$N_HOSP"           1
expect "UMCH present"           "$N_UMCH"           1
expect "donor"                  "$N_DONOR"          1
expect "rider"                  "$N_RIDER"          1
expect "hospital staff"         "$N_STAFF"          1
expect "ops admin"              "$N_ADMIN"          1
expect "circle leader"          "$N_LEADER"         1
expect "circle"                 "$N_CIRCLE"         1
expect "donor phone verified"   "$N_DONOR_VERIFIED" 1
expect "rider phone verified"   "$N_RIDER_VERIFIED" 1
expect "rider on duty"          "$N_RIDER_DUTY"     1
expect "circle codes"           "$N_CODES"          2

# --------------------------------------------------------------- one real flow, rolled back
# A request at UMCH must alert exactly one donor, and that donor's mission must be taken by the one
# rider. Everything happens inside a transaction that is rolled back, so the pilot database is left
# with zero requests: this proves the wiring without polluting the demo.
if [ "$fail" = "0" ]; then
  echo "== flow: request -> approve -> alert -> donor accepts -> rider takes the trip"
  if ! psql_ -d "$DB" -q -At -v ON_ERROR_STOP=1 \
      -v donor_phone="$PILOT_DONOR_PHONE" -v rider_phone="$PILOT_RIDER_PHONE" \
      -v staff_phone="$PILOT_STAFF_PHONE" <<'SQL' | sed 's/^/   /'
BEGIN;
SET LOCAL pilot.staff = :'staff_phone';
SET LOCAL pilot.donor = :'donor_phone';
SET LOCAL pilot.rider = :'rider_phone';
DO $$
DECLARE
    v_hospital int; v_circle int; v_staff int; v_donor int; v_rider int;
    v_req int; v_slip int; v_mission int; v_alerts int; v_alerted_donor int; v_token text; v_round int; v_count int;
    v_pickup char(4); v_dropoff char(4); v_arrival char(4); v_fare int; v_km numeric;
    v_result text; v_taken int;
BEGIN
    SELECT hospital_id INTO v_hospital FROM hospital WHERE name = 'United Medical College Hospital';
    SELECT community_id INTO v_circle FROM community WHERE name = 'United City Pilot Circle';
    SELECT user_id INTO v_staff FROM app_user WHERE phone = current_setting('pilot.staff');
    SELECT user_id INTO v_donor FROM app_user WHERE phone = current_setting('pilot.donor');
    SELECT user_id INTO v_rider FROM app_user WHERE phone = current_setting('pilot.rider');

    CALL submit_request(v_hospital, 'Pilot Flow Check', '01899999999', 'O+', 1, 'urgent',
                        now() + interval '2 hours', 'pilot-flow.png',
                        'pilot-flow-' || gen_random_uuid(), v_circle, 'FAMILY-UMCH',
                        v_req, v_token);
    SELECT slip_id INTO v_slip FROM blood_request WHERE request_id = v_req;
    CALL review_slip(v_slip, v_staff, true);
    CALL send_alert_wave(v_req, 5, 10, v_round, v_count);

    SELECT count(*), max(donor_id) INTO v_alerts, v_alerted_donor
      FROM donor_alert WHERE request_id = v_req;
    IF v_alerts <> 1 THEN
        RAISE EXCEPTION 'expected exactly 1 alerted donor, got %', v_alerts;
    END IF;
    IF v_alerted_donor <> v_donor THEN
        RAISE EXCEPTION 'the alerted donor is not the pilot donor';
    END IF;

    CALL accept_request(v_req, v_donor, v_result, v_mission);
    IF v_result <> 'accepted' THEN
        RAISE EXCEPTION 'the pilot donor could not accept (result %)', v_result;
    END IF;
    CALL set_mission_ride_preference(v_mission, v_donor, true, v_arrival);
    CALL accept_mission(v_mission, v_rider, v_pickup, v_dropoff, v_arrival, v_fare, v_km);

    SELECT rider_id INTO v_taken FROM mission WHERE mission_id = v_mission;
    IF v_taken <> v_rider THEN
        RAISE EXCEPTION 'the trip was not taken by the pilot rider';
    END IF;

    RAISE NOTICE 'ok: 1 alert to the pilot donor, trip taken by the pilot rider (rolled back)';
END $$;
ROLLBACK;
SQL
  then
    echo "   FAIL  the pilot flow did not pass"; fail=1
  fi
fi

if [ "$fail" != "0" ]; then
  echo
  echo "PILOT SEED FAILED. The database is not what the runbook promises." >&2
  exit 1
fi

# --------------------------------------------------------------- what the operator needs
cat <<EOF

PILOT READY: $DB  (exactly 1 hospital, 1 donor, 1 rider)

  Hospital   United Medical College Hospital, United City, Madani Avenue, Satarkul
             family code FAMILY-UMCH   member code JOIN-UMCH

  Staff      $PILOT_STAFF_PHONE          approve slips, run the counter
  Donor      $PILOT_DONOR_PHONE          O+, verified, 400 m from UMCH
  Rider      $PILOT_RIDER_PHONE          on duty, 500 m from UMCH
  Leader     $PILOT_LEADER_PHONE         United City Pilot Circle
  Ops        $PILOT_OPS_PHONE            overdue approvals, relay calls, payouts
  Password   $PILOT_PASSWORD             (same for all five accounts)
  Forced change on first sign-in: $PILOT_MUST_CHANGE

  Web        $WEB_URL
  API        $API_URL/api/health
  Database   postgresql://$DB_USER@$DB_HOST:$DB_PORT/$DB

  Point the API at this database (run.sh always rebuilds the demo database, so start the API
  directly instead):
    cd bloodride/backend
    DATABASE_URL=postgresql://$DB_USER@$DB_HOST:$DB_PORT/$DB .venv/bin/python run.py --reload
  Or run the whole stack with Docker + Caddy + Tesseract:
    bash bloodride/scripts/pilot_up.sh --docker

  Walkthrough: bloodride/PILOT_RUNBOOK.md
EOF
