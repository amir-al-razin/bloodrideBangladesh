#!/usr/bin/env bash
# Builds the whole database into an EMPTY database:
#   bash db/build.sh bloodride                 (env PGHOST/PGPORT/PGUSER as usual)
#
# Order matters: the baseline files create the tables, procedures, triggers and roles; then every
# migration in db/migrations runs in numeric order; then the sample data. A migration therefore may
# rely on the baseline, and the seed may rely on a migration.
#
# Changing the schema means adding db/migrations/NNNN_name.sql. Never edit a migration that has
# already been applied anywhere: add the next number.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")" && pwd)
DB=${1:-bloodride}
SEED=${2:-seed}   # pass --no-seed to leave the database empty
. "$ROOT/../scripts/db_env.sh"
psql_() { psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB" -q -v ON_ERROR_STOP=1 "$@"; }

for f in schema triggers routines views roles; do
  psql_ -f "$ROOT/$f.sql"
done

applied=0
for m in "$ROOT/migrations"/*.sql; do
  [ -e "$m" ] || continue
  psql_ -f "$m" > /dev/null
  applied=$((applied + 1))
done

[ "$SEED" = "--no-seed" ] || psql_ -f "$ROOT/seed.sql" > /dev/null

psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB" -Atc "SELECT 'built: ' || (SELECT count(*) FROM donor) || ' donors, '
                              || (SELECT count(*) FROM hospital) || ' hospitals, '
                              || (SELECT count(*) FROM donor WHERE next_eligible_date > current_date)
                              || ' inside the 90-day wait, ' || $applied || ' migration(s) applied'"
