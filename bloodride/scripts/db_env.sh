# Sourced by the scripts that need the database. Resolves the server from backend/.env (or the
# committed .env.example), never from PG* variables in your shell: those are usually set for another
# project on this machine and will silently send psql to the wrong server. That cost us once.
#
# Sets: DB_HOST DB_PORT DB_USER   (leaves PGPASSWORD alone, which CI needs)
BLOODRIDE_ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
unset PGHOST PGPORT PGUSER PGDATABASE

ENVFILE="$BLOODRIDE_ROOT/backend/.env"
[ -f "$ENVFILE" ] || ENVFILE="$BLOODRIDE_ROOT/backend/.env.example"
DB_URL=${DATABASE_URL:-${TEST_BASE_URL:-$(sed -n 's/^DATABASE_URL=//p' "$ENVFILE" | head -1)}}
DB_URL=${DB_URL:-postgresql://postgres@localhost:5433/bloodride}

rest=${DB_URL#*://}
USERPASS=${rest%%@*}
DB_USER=${USERPASS%%:*}
rest=${rest#*@}
HOSTPORT=${rest%%/*}
DB_HOST=${HOSTPORT%%:*}
DB_PORT=${HOSTPORT##*:}
[ "$DB_PORT" = "$HOSTPORT" ] && DB_PORT=5432
export DB_HOST DB_PORT DB_USER
