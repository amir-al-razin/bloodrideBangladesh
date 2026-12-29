#!/usr/bin/env bash
# Runs BloodRide on Linux or macOS with one command:  ./run.sh
#   ./run.sh          fresh database with sample data, then API + website
#   ./run.sh --keep   keep the data from the last run
# Needs: Docker (for the database), Python 3.12+ with uv or venv, Node 20+.
# Open the URL it prints. Ctrl+C stops the API and website; the database container keeps running.
# It picks the first free port from 8000 and 3000, so a stuck container can never block your day.
# (stop it with: docker stop bloodride-db).
set -euo pipefail
ROOT=$(cd "$(dirname "$0")" && pwd)
KEEP=${1:-}
# Untracked, per checkout: a second copy on one machine names its own database here, so that starting
# it never drops the database another copy is using.
[ -f "$ROOT/.local-db" ] && . "$ROOT/.local-db"
DB_CONTAINER=${BLOODRIDE_DB_CONTAINER:-bloodride-db}
DB_PORT=${BLOODRIDE_DB_PORT:-5433}
export PGHOST=localhost PGPORT=$DB_PORT PGUSER=postgres
# Set here so a DATABASE_URL left over from another project can never point the API somewhere else.
export DATABASE_URL="postgresql://postgres@localhost:$DB_PORT/bloodride"
export DEMO_MODE=1   # relaxes the login limit for a one-laptop demo; ignored in production

# One start per checkout: a second one would drop the database under the first. The servers inherit
# the lock, so it is held for exactly as long as anything from the last start is still alive.
exec 9>"$ROOT/.run.lock"
if ! flock -n 9; then
  echo "BloodRide is ALREADY RUNNING from this folder. Nothing was changed."
  echo "  Open:    http://localhost:$(sed -n 's/^WEB_PORT=//p' "$ROOT/.ports" 2>/dev/null)/request"
  echo "  Restart: press Ctrl+C in the terminal where it runs, then start it again."
  echo "  Cannot find that terminal? Run:  fuser -k $ROOT/.run.lock"
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "Docker is not answering. Start it (sudo snap start docker, or sudo systemctl start docker), then run this again."
  exit 1
fi

free_port() {  # free_port <first try>
  local p=$1
  while ss -ltn 2>/dev/null | grep -q ":$p "; do p=$((p + 1)); done
  echo "$p"
}
API_PORT=$(free_port 8000)
WEB_PORT=$(free_port 3000)
export PORT=$API_PORT API_ORIGIN=http://127.0.0.1:$API_PORT FRONTEND_URL=http://localhost:$WEB_PORT
# Record the choice, so preflight.sh, contract_check.sh, web_check.sh and `start.sh status` look at
# the server that is actually running. Without this, a busy 8000/3000 turns the gate into "the stack is
# not running" forever, on a healthy stack. bloodride/.ports is gitignored.
printf 'API_PORT=%s\nWEB_PORT=%s\n' "$API_PORT" "$WEB_PORT" > "$ROOT/.ports"

echo "== Database (PostGIS in Docker, port $DB_PORT)"
if ! docker ps -a --format '{{.Names}}' | grep -qx "$DB_CONTAINER"; then
  docker create --name "$DB_CONTAINER" -p "$DB_PORT":5432 -e POSTGRES_HOST_AUTH_METHOD=trust \
    ${BLOODRIDE_DB_VOLUME:+-v "$BLOODRIDE_DB_VOLUME":/var/lib/postgresql/data} postgis/postgis:16-3.4 >/dev/null
fi
if ! docker start "$DB_CONTAINER" >/dev/null; then
  echo "The database container $DB_CONTAINER did not start, usually because port $DB_PORT is busy."
  echo "See what holds it with  docker ps  and stop that, then run this again."
  exit 1
fi
for _ in $(seq 1 60); do pg_isready -q -d postgres && break; sleep 1; done
pg_isready -q -d postgres || { echo "The database did not answer. See: docker logs $DB_CONTAINER"; exit 1; }
if [ "$KEEP" != "--keep" ] || ! psql -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname='bloodride'" | grep -q 1; then
  echo "fresh database with sample data"
  psql -d postgres -qc "DROP DATABASE IF EXISTS bloodride WITH (FORCE)" -c "CREATE DATABASE bloodride"
  PGOPTIONS="-c client_min_messages=warning" bash "$ROOT/db/build.sh" bloodride
  rm -rf "$ROOT/backend/uploads"
fi

echo "== Backend (FastAPI, port $API_PORT)"
cd "$ROOT/backend"
if [ ! -x .venv/bin/python ]; then
  if command -v uv >/dev/null; then uv venv -q .venv && uv pip install -q --python .venv/bin/python -r requirements.txt
  else python3 -m venv .venv && .venv/bin/pip install -q -r requirements.txt; fi
fi
[ -f .env ] || cp .env.example .env
.venv/bin/python run.py --reload & API=$!

echo "== Website (Next.js, port $WEB_PORT)"
cd "$ROOT/frontend"
[ -d node_modules ] || npm install --silent
npm run dev -- -p "$WEB_PORT" & WEB=$!

trap 'kill $API $WEB 2>/dev/null' EXIT INT TERM
for _ in $(seq 1 90); do
  curl -sf -o /dev/null --max-time 60 "http://localhost:$WEB_PORT/request" &&
    curl -sf -o /dev/null --max-time 2 "http://127.0.0.1:$API_PORT/api/health" && break
  sleep 1
done
echo
[ "$WEB_PORT" = 3000 ] || echo "NOTE: port 3000 is busy, so use port $WEB_PORT. Nothing else to do; close any old :3000 tab."
echo "Ready. Open http://localhost:$WEB_PORT/request   (sample accounts: docs/DEMO_SCRIPT.md)"
echo "API on :$API_PORT, website on :$WEB_PORT, database $DB_CONTAINER on :$DB_PORT. Ctrl+C stops it."
wait
