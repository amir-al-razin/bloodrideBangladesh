#!/usr/bin/env bash
# Runs the whole test suite on a throwaway database.
# Why: the tests otherwise share DATABASE_URL with the dev database, so a half-finished
# request left over from a demo could make a test pass (or fail) by accident.
# This builds bloodride_test from db/build.sql every time: a green run always means green.
#
#   bash scripts/test.sh              # all tests
#   bash scripts/test.sh -k rest      # any pytest argument is passed through
#
# Needs the database server from ./run.sh (Docker container bloodride-db, port 5433).
# The server is taken from backend/.env, not from PG* variables in your shell, because
# those are usually set for some other project and would send psql to the wrong server.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
TEST_DB=${TEST_DB:-bloodride_test}

unset PGHOST PGPORT PGUSER PGDATABASE   # keep PGPASSWORD: CI passes it

# .env is a secret and is never committed; a teammate who just cloned has only .env.example.
ENVFILE="$ROOT/backend/.env"
[ -f "$ENVFILE" ] || ENVFILE="$ROOT/backend/.env.example"
URL=${TEST_BASE_URL:-$(sed -n 's/^DATABASE_URL=//p' "$ENVFILE" | head -1)}
URL=${URL:-postgresql://postgres@localhost:5433/bloodride}
rest=${URL#*://}
DB_USER=${rest%%@*}
rest=${rest#*@}
HOSTPORT=${rest%%/*}
DB_HOST=${HOSTPORT%%:*}
DB_PORT=${HOSTPORT##*:}
[ "$DB_PORT" = "$HOSTPORT" ] && DB_PORT=5432

psql_() { psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -v ON_ERROR_STOP=1 "$@"; }

if ! psql_ -d postgres -qc 'SELECT 1' > /dev/null 2>&1; then
  echo "no database on $DB_HOST:$DB_PORT as $DB_USER. Start it with ./run.sh, or: docker start bloodride-db" >&2
  exit 1
fi

psql_ -d postgres -qc "DROP DATABASE IF EXISTS $TEST_DB WITH (FORCE)" \
                     -c "CREATE DATABASE $TEST_DB"
psql_ -d "$TEST_DB" -q -f "$ROOT/db/build.sql" > /dev/null

cd "$ROOT/backend"
PY=.venv/bin/python
if [ ! -x "$PY" ]; then
  if python3 -c "import pytest" 2>/dev/null; then
    PY=python3                      # CI installs the requirements into the runner's python
  else
    # a fresh clone has no environment yet: make one, the same way run.sh does, instead of failing
    echo "== first run: creating backend/.venv"
    if command -v uv >/dev/null; then
      uv venv -q .venv && uv pip install -q --python .venv/bin/python -r requirements.txt
    else
      python3 -m venv .venv && .venv/bin/pip install -q -r requirements.txt
    fi
  fi
fi

echo "== $TEST_DB built from db/build.sql, running pytest"
TEST_DATABASE_URL="postgresql://$DB_USER@$DB_HOST:$DB_PORT/$TEST_DB" "$PY" -m pytest -q "$@"
