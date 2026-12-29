#!/usr/bin/env bash
# Back to a clean stage demo, while `start.sh dev` keeps running:
#   bash start.sh reset
# Rebuilds the sample database (no requests in flight) and opens each demo page once, so the dev
# server has compiled it before anybody is watching.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
port() { sed -n "s/^$1=//p" "$ROOT/.ports" 2>/dev/null | tail -1; }
WEB=${WEB_URL:-http://localhost:$(p=$(port WEB_PORT); echo "${p:-3000}")}
[ -f "$ROOT/.local-db" ] && . "$ROOT/.local-db"
# never taken from the shell: this drops a database
export DATABASE_URL="postgresql://postgres@localhost:${BLOODRIDE_DB_PORT:-5433}/bloodride"
if flock -n "$ROOT/.run.lock" true; then
  echo "BloodRide is not running, so nothing was reset. Start it first:  bash $(dirname "$ROOT")/start.sh dev"
  exit 1
fi
PGOPTIONS="-c client_min_messages=warning" bash "$ROOT/scripts/reset.sh" --empty
rm -rf "$ROOT/backend/uploads"
echo "opening the demo pages once (the first time takes about a minute)"
for path in / /request /staff /alert/1 /rider /donor /certificate/1 /ops /track/warmup; do
  curl -s -o /dev/null --max-time 90 "$WEB$path" || echo "  $path did not answer: is 'start.sh dev' running?"
done
echo "clean demo ready: $WEB/request"
