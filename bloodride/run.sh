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
export PGHOST=localhost PGPORT=5433 PGUSER=postgres

free_port() {  # free_port <first try>
  local p=$1
  while ss -ltn 2>/dev/null | grep -q ":$p "; do p=$((p + 1)); done
  echo "$p"
}
API_PORT=$(free_port 8000)
WEB_PORT=$(free_port 3000)
export PORT=$API_PORT API_ORIGIN=http://127.0.0.1:$API_PORT
# Record the choice, so preflight.sh, contract_check.sh, web_check.sh and `start.sh status` look at
# the server that is actually running. Without this, a busy 8000/3000 turns the gate into "the stack is
# not running" forever, on a healthy stack. bloodride/.ports is gitignored.
printf 'API_PORT=%s\nWEB_PORT=%s\n' "$API_PORT" "$WEB_PORT" > "$ROOT/.ports"

echo "== Database (PostGIS in Docker, port 5433)"
if ! docker ps -a --format '{{.Names}}' | grep -qx bloodride-db; then
  docker run -d --name bloodride-db -p 5433:5432 -e POSTGRES_HOST_AUTH_METHOD=trust postgis/postgis:16-3.4 >/dev/null
fi
docker start bloodride-db >/dev/null
for _ in $(seq 1 30); do pg_isready -q -d postgres && break; sleep 1; done
if [ "$KEEP" != "--keep" ] || ! psql -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname='bloodride'" | grep -q 1; then
  echo "fresh database with sample data"
  psql -d postgres -qc "DROP DATABASE IF EXISTS bloodride WITH (FORCE)" -c "CREATE DATABASE bloodride"
  bash "$ROOT/db/build.sh" bloodride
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
echo
echo "Open http://localhost:$WEB_PORT   (demo password for all sample accounts: bloodride123)"
echo "API on :$API_PORT, website on :$WEB_PORT. If a container already owns 8000 or 3000, that is why."
echo "Recorded in bloodride/.ports: bloodride check and bloodride status read the same two ports."
wait
