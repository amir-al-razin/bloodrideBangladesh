#!/usr/bin/env bash
# Brings up the minimal pilot (1 hospital, 1 donor, 1 rider) and prints the walkthrough table.
#
#   bash scripts/pilot_up.sh                 # local: postgres already running, dev servers with reload
#   bash scripts/pilot_up.sh --docker        # the production stack: Docker + Caddy + Tesseract OCR
#   bash scripts/pilot_up.sh --check         # is the pilot database still exactly 1/1/1?
#
# Local mode uses the pilot database (default bloodride_pilot) and starts the API and website
# directly on the usual ports (run.sh rebuilds the demo database, so it is not used here).
# Docker mode uses docker-compose.prod.yml, where everything is in containers, Caddy serves 80/443
# with TLS, and the API image has live Tesseract OCR.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
. "$ROOT/scripts/db_env.sh"

MODE=local
for arg in "$@"; do
  case "$arg" in
    --docker) MODE=docker ;;
    --check)  MODE=check ;;
    -h|--help)
      sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
      exit 0 ;;
    *) echo "unknown argument: $arg" >&2; exit 2 ;;
  esac
done

DB=${PILOT_DB:-bloodride_pilot}
WEB_URL=${PILOT_WEB:-http://localhost:3000}
API_URL=${PILOT_API:-http://localhost:8000}
PILOT_PASSWORD=${PILOT_PASSWORD:-pilot-bloodride-2026}
PILOT_DONOR_PHONE=${PILOT_DONOR_PHONE:-01711111111}
PILOT_RIDER_PHONE=${PILOT_RIDER_PHONE:-01911111111}
PILOT_STAFF_PHONE=${PILOT_STAFF_PHONE:-01500000004}
PILOT_LEADER_PHONE=${PILOT_LEADER_PHONE:-01750000004}
PILOT_OPS_PHONE=${PILOT_OPS_PHONE:-01700000000}

print_table() {
  cat <<EOF

  BloodRide pilot - what to open

  +----------------------+--------------------------------------------+
  | Web (family, staff,  | $WEB_URL
  | donor, rider, ops)   |   /request   family sends a slip (no account)
  |                      |   /staff     approve the slip, counter codes
  |                      |   /donor     the one donor's alerts
  |                      |   /rider     the one rider's trips
  |                      |   /ops       overdue approvals, relay calls
  |                      |   /leader    circle members and codes
  +----------------------+--------------------------------------------+
  | API health           | $API_URL/api/health
  | Database             | $DB  (on $DB_HOST:$DB_PORT)
  | Accounts             | see the block printed by scripts/seed_pilot.sh
  | Family code          | FAMILY-UMCH
  | Member code          | JOIN-UMCH
  +----------------------+--------------------------------------------+

  Walkthrough: bloodride/PILOT_RUNBOOK.md
EOF
}

# .env.prod is a KEY=value file, not a shell script: do not `source` it (a password with a space or a
# '#' would run commands or be truncated). Read the keys we actually hand to the seed instead.
env_value() {  # env_value <FILE> <NAME>
  sed -n "s/^${2}=//p" "$1" 2>/dev/null | tail -1 | sed 's/^"//; s/"$//'
}
apply_env_file() {
  local file=$1 key value
  for key in PILOT_PASSWORD PILOT_DONOR_PHONE PILOT_RIDER_PHONE PILOT_STAFF_PHONE \
             PILOT_LEADER_PHONE PILOT_OPS_PHONE PILOT_MUST_CHANGE \
             POSTGRES_USER POSTGRES_DB PUBLIC_URL; do
    value=$(env_value "$file" "$key")
    [ -n "$value" ] && export "$key=$value"
  done
  return 0
}

case "$MODE" in
  check)
    bash "$ROOT/scripts/seed_pilot.sh" --check
    exit 0
    ;;
  docker)
    ENVFILE=${PILOT_ENV_FILE:-$ROOT/.env.prod}
    if [ ! -f "$ENVFILE" ]; then
      echo "missing $ENVFILE" >&2
      echo "copy the template and fill in the secrets:" >&2
      echo "  cp $ROOT/.env.example $ENVFILE" >&2
      exit 1
    fi
    # the pilot accounts come from the same file the stack reads, or the runbook prints credentials
    # that do not work: an operator who sets PILOT_PASSWORD in .env.prod must get that password.
    apply_env_file "$ENVFILE"
    PILOT_PASSWORD=${PILOT_PASSWORD:-$(env_value "$ENVFILE" PILOT_PASSWORD)}
    PILOT_PASSWORD=${PILOT_PASSWORD:-pilot-bloodride-2026}
    # the same rule scripts/seed_pilot.sh applies, because this path writes the pilot rows too
    if [ "${ENVIRONMENT:-production}" = "production" ]; then
      case "$PILOT_PASSWORD" in
        ""|CHANGE_ME*|pilot-bloodride-2026|bloodride123|sprint2-login)
          echo "PILOT_PASSWORD is a demo or template value, and this is the production stack." >&2
          echo "  Set a real 12+ character password in $ENVFILE (PILOT_PASSWORD=...) and run this again." >&2
          exit 1 ;;
      esac
      [ "${#PILOT_PASSWORD}" -ge 12 ] || {
        echo "PILOT_PASSWORD is shorter than 12 characters, and this is the production stack." >&2
        exit 1
      }
    fi
    echo "== building and starting the production stack (Caddy + Tesseract OCR)"
    docker compose --env-file "$ENVFILE" -f "$ROOT/docker-compose.prod.yml" up -d --build
    echo "== waiting for the API health check"
    # Ask the API container itself, not http://localhost/: with SITE_ADDRESS=a-real-domain Caddy answers
    # a Host: localhost request with 404, so the old probe ran its whole budget and then continued in
    # silence, telling the operator nothing. 120 seconds covers a cold build's first boot and migrations.
    healthy=0
    for _ in $(seq 1 60); do
      if docker compose --env-file "$ENVFILE" -f "$ROOT/docker-compose.prod.yml" exec -T api \
           python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=3)" \
           > /dev/null 2>&1; then
        healthy=1
        break
      fi
      sleep 2
    done
    if [ "$healthy" != "1" ]; then
      echo "the api did not answer /api/health after 120 s. Last 40 lines:" >&2
      docker compose --env-file "$ENVFILE" -f "$ROOT/docker-compose.prod.yml" logs --tail=40 api >&2 || true
      exit 1
    fi
    echo "   api is healthy"
    # the production database started empty: put the one hospital, donor and rider in it
    donors=$(docker compose --env-file "$ENVFILE" -f "$ROOT/docker-compose.prod.yml" exec -T db \
      psql -U "${POSTGRES_USER:-bloodride}" -d "${POSTGRES_DB:-bloodride}" -Atc \
      "SELECT count(*) FROM donor" 2>/dev/null || echo "?")
    if [ "$donors" = "0" ]; then
      echo "== seeding the pilot rows into the production database"
      docker compose --env-file "$ENVFILE" -f "$ROOT/docker-compose.prod.yml" exec -T db \
        psql -U "${POSTGRES_USER:-bloodride}" -d "${POSTGRES_DB:-bloodride}" -q -v ON_ERROR_STOP=1 \
          -v pilot_password="$PILOT_PASSWORD" \
          -v donor_phone="$PILOT_DONOR_PHONE" \
          -v rider_phone="$PILOT_RIDER_PHONE" \
          -v staff_phone="$PILOT_STAFF_PHONE" \
          -v leader_phone="$PILOT_LEADER_PHONE" \
          -v ops_phone="$PILOT_OPS_PHONE" \
          -v must_change="${PILOT_MUST_CHANGE:-false}" \
          < "$ROOT/db/pilot_seed.sql"
    fi
    WEB_URL=${PUBLIC_URL:-http://localhost}
    API_URL=${PUBLIC_URL:-http://localhost}
    print_table
    ;;
  local)
    echo "== pilot database: $DB"
    bash "$ROOT/scripts/seed_pilot.sh"
    cat <<EOF

  Start the two servers in separate terminals. Do not use run.sh here: it always rebuilds the demo
  database. Point the API at the pilot database directly:

    cd $ROOT/backend
    DATABASE_URL=postgresql://$DB_USER@$DB_HOST:$DB_PORT/$DB .venv/bin/python run.py --reload

    cd $ROOT/frontend && npm run dev

  Then open $WEB_URL/request and follow the walkthrough.
EOF
    print_table
    ;;
esac
