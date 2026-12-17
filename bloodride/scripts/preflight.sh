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

api_up() { curl -sS --max-time 2 -o /dev/null "http://localhost:8000/api/health" 2>/dev/null; }
web_up() { curl -sS --max-time 2 -o /dev/null "http://localhost:3000" 2>/dev/null; }

echo "preflight for $ROOT"

step "migrations have the right shape and the baseline is untouched" \
     "$PYTHON" "$ROOT/scripts/check_migrations.py" --files
[ -n "$PACKAGE" ] && step "this diff stays inside package $PACKAGE" \
     "$PYTHON" "$ROOT/scripts/check_ownership.py" --package "$PACKAGE" --files-from-git main

step "all database and API rules hold on a throwaway database" bash "$ROOT/scripts/test.sh" -q

if [ "$FULL" = "1" ]; then
  if api_up; then
    step "the JSON every screen reads still has its keys" bash "$ROOT/scripts/contract_check.sh"
  else
    skip "the JSON contracts (start ./run.sh first)"
  fi
  # the page walk needs BOTH services: a page with a dead API behind it fails for the wrong reason,
  # and a red check that means "you did not start the server" teaches people to ignore red.
  if api_up && web_up && command -v agent-browser >/dev/null; then
    step "every page renders with no console error" bash "$ROOT/scripts/web_check.sh"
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
