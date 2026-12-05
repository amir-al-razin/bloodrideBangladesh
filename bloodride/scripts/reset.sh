#!/usr/bin/env bash
# Rebuilds the DEV database from db/*.sql and puts the demo state back.
# Run this after changing anything in db/: the SQL files build a database from empty, so a database
# built before your change is a database of lies. (learned the hard way, twice)
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
psql_() { psql -h localhost -p 5433 -U postgres "$@"; }
psql_ -d postgres -qc "DROP DATABASE IF EXISTS bloodride WITH (FORCE)" -c "CREATE DATABASE bloodride"
psql_ -d bloodride -q -v ON_ERROR_STOP=1 -f "$ROOT/db/build.sql" | tail -1
[ "${1:-}" = "--empty" ] || bash "$ROOT/scripts/demo_state.sh" | tail -3
echo "dev database rebuilt"
