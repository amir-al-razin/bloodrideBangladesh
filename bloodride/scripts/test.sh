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

. "$ROOT/scripts/db_env.sh"

psql_() { psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -v ON_ERROR_STOP=1 "$@"; }

if ! psql_ -d postgres -qc 'SELECT 1' > /dev/null 2>&1; then
  echo "no database on $DB_HOST:$DB_PORT as $DB_USER. Start it with ./run.sh, or: docker start bloodride-db" >&2
  exit 1
fi

psql_ -d postgres -qc "DROP DATABASE IF EXISTS $TEST_DB WITH (FORCE)" \
                     -c "CREATE DATABASE $TEST_DB"
bash "$ROOT/db/build.sh" "$TEST_DB" > /dev/null

cd "$ROOT/backend"
PY=$(command -v python3 || command -v python || true)
if [ -n "$PY" ] && ! "$PY" -c "import sys" >/dev/null 2>&1; then
  PY=$(command -v python || true)
fi
if [ -z "$PY" ] || ! "$PY" -c "import sys" >/dev/null 2>&1; then
  echo "python3 or python is required" >&2
  exit 1
fi

VENV_PY=.venv/bin/python
if [ ! -x "$VENV_PY" ]; then
  if "$PY" -c "import pytest" 2>/dev/null; then
    VENV_PY="$PY"                      # CI installs the requirements into the runner's python
  else
    # a fresh clone has no environment yet: make one, the same way run.sh does, instead of failing
    echo "== first run: creating backend/.venv"
    if command -v uv >/dev/null; then
      uv venv -q .venv && uv pip install -q --python .venv/bin/python -r requirements.txt
    else
      "$PY" -m venv .venv && .venv/bin/pip install -q -r requirements.txt
    fi
  fi
fi

echo "== $TEST_DB built from db/build.sql, running pytest"
TEST_DATABASE_URL="postgresql://$DB_USER@$DB_HOST:$DB_PORT/$TEST_DB" "$VENV_PY" -m pytest -q "$@"
