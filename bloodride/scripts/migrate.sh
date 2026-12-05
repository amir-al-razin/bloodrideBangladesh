#!/usr/bin/env bash
# Brings an existing database up to date WITHOUT dropping it: applies the migrations that are not yet
# in schema_version, in order. On an empty database it builds everything from scratch.
#
#   bash scripts/db/migrate.sh [dbname]          build if empty, else apply what is missing
#   MIGRATE_SEED=1 bash scripts/migrate.sh       seed a fresh database (demo); 0 for a pilot
#
# This is the difference between a demo and something a hospital can actually use: until now the only
# operation was "drop and rebuild".
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
DB=${1:-bloodride}
. "$ROOT/scripts/db_env.sh"
psql_() { psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB" -At -v ON_ERROR_STOP=1 "$@"; }
SEED_FLAG="--no-seed"; [ "${MIGRATE_SEED:-0}" = "1" ] && SEED_FLAG=""

built=$(psql_ -c "SELECT to_regclass('public.schema_version') IS NOT NULL" 2>/dev/null || echo f)
if [ "$built" != "t" ]; then
  echo "== empty database: building from the baseline"
  bash "$ROOT/db/build.sh" "$DB" $SEED_FLAG
  exit 0
fi

applied=0
for m in $(ls "$ROOT/db/migrations"/*.sql 2>/dev/null | sort); do
  version=$(basename "$m" .sql)
  done_already=$(psql_ -c "SELECT count(*) FROM schema_version WHERE version = '$version'")
  if [ "$done_already" = "0" ]; then
    echo "== applying $version"
    psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB" -q -v ON_ERROR_STOP=1 -f "$m"
    applied=$((applied + 1))
  fi
done
echo "== $applied migration(s) applied; $(psql_ -c 'SELECT count(*) FROM schema_version') recorded"
