#!/usr/bin/env bash
# Everything that must be green before anyone, human or agent, says "done".
#
#   bash scripts/preflight.sh            # checks that need no running services
#   bash scripts/preflight.sh 3          # also: is this diff inside package 3?
#   bash scripts/preflight.sh 3 --full   # also: the JSON contracts and every web page
#
# An AI agent that reports success without running this is wrong, even if its change looks right.
# Each line prints PASS or FAIL, and the exit code is non-zero if anything failed.
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
PACKAGE=""; FULL=0; ALLOW_SKIPS=0
for arg in "$@"; do
  case "$arg" in
    --full) FULL=1 ;;
    --allow-skips) ALLOW_SKIPS=1 ;;
    [0-9]*) PACKAGE=$arg ;;
  esac
done
FAILED=0
SKIPPED=0
RESULTS=""

PYTHON=$(command -v python3 || command -v python || true)
if [ -n "$PYTHON" ] && ! "$PYTHON" -c "import sys" >/dev/null 2>&1; then
  PYTHON=$(command -v python || true)
fi

step() {  # step <label> <command...>
  local label=$1; shift
  if timeout 300 "$@" > /tmp/preflight.log 2>&1; then
    RESULTS="$RESULTS
  PASS  $label"
  else
    RESULTS="$RESULTS
  FAIL  $label
$(tail -6 /tmp/preflight.log | sed 's/^/        /')"
    FAILED=$((FAILED + 1))
  fi
}

skip() { RESULTS="$RESULTS
  SKIP  $1"
  SKIPPED=$((SKIPPED + 1)); }

# The ports, resolved the same way as `bloodride status`: API_URL/WEB_URL if set, else the two ports
# `bloodride dev` recorded in bloodride/.ports, else the conventional 8000/3000. A port-blind gate is a
# gate that says "start the stack first" to someone whose stack is running.
PORTS_FILE=$ROOT/.ports
port_of() {  # port_of <NAME> <default>
  local name=$1 fallback=$2 found=""
  if [ -f "$PORTS_FILE" ]; then
    found=$(grep -E "^${name}=" "$PORTS_FILE" 2>/dev/null | tail -1 | cut -d= -f2)
  fi
  case "$found" in
    ''|*[!0-9]*) echo "$fallback" ;;
    *)           echo "$found" ;;
  esac
}
API_URL=${API_URL:-http://localhost:$(port_of API_PORT 8000)}
WEB_URL=${WEB_URL:-http://localhost:$(port_of WEB_PORT 3000)}
api_up() { curl -sS --max-time 2 -o /dev/null "$API_URL/api/health" 2>/dev/null; }
web_up() { curl -sS --max-time 2 -o /dev/null "$WEB_URL" 2>/dev/null; }

echo "preflight for $ROOT"
echo "  api $API_URL"
echo "  web $WEB_URL"

step "migrations have the right shape and the baseline is untouched" \
     "$PYTHON" "$ROOT/scripts/check_migrations.py" --files
[ -n "$PACKAGE" ] && step "this diff stays inside package $PACKAGE" \
     "$PYTHON" "$ROOT/scripts/check_ownership.py" --package "$PACKAGE" --files-from-git main

step "all database and API rules hold on a throwaway database" bash "$ROOT/scripts/test.sh" -q

if [ "$FULL" = "1" ]; then
  if api_up; then
    step "the JSON every screen reads still has its keys" \
         env CONTRACT_API="$API_URL" bash "$ROOT/scripts/contract_check.sh"
  else
    skip "the JSON contracts (no API on $API_URL; start it with: bloodride dev)"
  fi
  # the page walk needs BOTH services: a page with a dead API behind it fails for the wrong reason,
  # and a red check that means "you did not start the server" teaches people to ignore red.
  if api_up && web_up && command -v agent-browser >/dev/null; then
    step "every page renders with no console error" \
         env API_URL="$API_URL" WEB_URL="$WEB_URL" bash "$ROOT/scripts/web_check.sh"
  else
    skip "the page walk (start it first: bloodride dev, or bloodride demo)"
  fi
fi

echo "$RESULTS"
echo
if [ "$FAILED" -eq 0 ] && [ "$SKIPPED" -gt 0 ] && [ "$ALLOW_SKIPS" = "0" ]; then
  echo "PREFLIGHT INCOMPLETE ($SKIPPED skipped). Start the stack first."
  exit 1
fi
if [ "$FAILED" -eq 0 ]; then
  echo "PREFLIGHT PASSED. Paste the last line of this output into the pull request."
  exit 0
fi
echo "PREFLIGHT FAILED ($FAILED). Fix it before you ask for review. Do not weaken a test to get past this."
exit 1
