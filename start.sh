#!/usr/bin/env bash
# The only command anyone needs, from any terminal, in any folder:
#
#   bash /full/path/to/bloodrideBangladesh/start.sh demo     the demo, with sample data, in containers
#   bash /full/path/to/bloodrideBangladesh/start.sh dev      daily development, reloads as you edit
#   bash /full/path/to/bloodrideBangladesh/start.sh reset    clean stage demo again (dev must be running)
#   bash /full/path/to/bloodrideBangladesh/start.sh check    the checks that decide if work is done
#   bash /full/path/to/bloodrideBangladesh/start.sh status   what is running right now
#   bash /full/path/to/bloodrideBangladesh/start.sh stop     stop the containers
#   bash /full/path/to/bloodrideBangladesh/start.sh restart   stop and start again, same data
#   bash /full/path/to/bloodrideBangladesh/start.sh undocker  remove the compose stack and free its ports
#   bash /full/path/to/bloodrideBangladesh/start.sh test     the test suite only
#   bash /full/path/to/bloodrideBangladesh/start.sh onboard [package]   what to read, and what to do next
#
# It finds the repository by itself, so the current folder never matters. Any AI agent should read
# AGENTS.md first and run `start.sh check` before saying anything is finished.
set -uo pipefail

# follow symlinks: this script is usually invoked through ~/.local/bin/bloodride, and the repository
# must be found from the real file, not from the link
SOURCE=${BASH_SOURCE[0]}
while [ -L "$SOURCE" ]; do
  LINK_DIR=$(cd -P "$(dirname "$SOURCE")" && pwd)
  SOURCE=$(readlink "$SOURCE")
  case $SOURCE in /*) ;; *) SOURCE=$LINK_DIR/$SOURCE ;; esac
done
ROOT=$(cd -P "$(dirname "$SOURCE")" && pwd)
COMPOSE=(docker compose -f "$ROOT/bloodride/docker-compose.yml" --project-directory "$ROOT/bloodride")

say() { printf '\n%s\n' "$*"; }

# `bloodride dev` (bloodride/run.sh) picks the first free port, so a stuck container or another project
# can never block the day. That only works if everything else reads the same ports: run.sh records them
# in bloodride/.ports (gitignored), and this script, preflight.sh, contract_check.sh and web_check.sh
# all resolve them the same way. An explicit API_URL/WEB_URL always wins.
PORTS_FILE=$ROOT/bloodride/.ports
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
URL=$WEB_URL
export API_URL WEB_URL          # so `check` and the scripts it runs probe the same ports

wait_healthy() {
  # 240 seconds, not 120: a cold machine builds two images, runs 17 migrations and seeds 3,000 donors
  # before /api/health first answers, and telling the operator it is broken while it is still working is
  # the failure mode this budget exists to remove.
  for _ in $(seq 1 120); do
    if curl -sS --max-time 2 -o /dev/null "$API_URL/api/health"; then
      say "api is up on $API_URL"
      return 0
    fi
    sleep 2
  done
  say "the api did not come up after 240 s. The last 40 log lines:"
  "${COMPOSE[@]}" logs --tail=40 api 2>&1 | sed 's/^/  /' || true
  say "full log: ${COMPOSE[*]} logs -f api"
  return 1
}

# A checkout with its own database (bloodride/.local-db) is a stage copy. The compose stack is shared
# by every checkout on this machine, so the compose actions must not be run from here.
LOCAL_DB=$ROOT/bloodride/.local-db
if [ -f "$LOCAL_DB" ]; then
  . "$LOCAL_DB"
  case "${1:-status}" in
    demo|up|restart|rebuild|undocker)
      say "'${1}' works on the shared containers and their data, so it is off in this folder. Use:  bash $ROOT/start.sh dev"
      exit 1 ;;
    stop|down)
      docker stop "$BLOODRIDE_DB_CONTAINER"
      say "database stopped. The website and API stop with Ctrl+C in the 'dev' terminal."
      exit 0 ;;
  esac
fi

case "${1:-status}" in
  demo|up)
    say "starting the containers (first run builds the images, about three minutes)"
    if [ "${1}" = "demo" ]; then export MIGRATE_SEED=1; fi
    "${COMPOSE[@]}" up -d --build || exit 1
    wait_healthy || exit 1
    say "open $URL  -  demo logins are in AGENTS.md"
    ;;
  dev)
    exec bash "$ROOT/bloodride/run.sh" "${@:2}"
    ;;
  reset)
    exec bash "$ROOT/bloodride/scripts/demo_reset.sh"
    ;;
  check)
    exec bash "$ROOT/bloodride/scripts/preflight.sh" "${2:-}" --full
    ;;
  test)
    exec bash "$ROOT/bloodride/scripts/test.sh" "${@:2}"
    ;;
  onboard)
    pkg="${2:-}"
    python3 "$ROOT/bloodride/scripts/package_brief.py" >/dev/null 2>&1 || true
    if [ -n "$pkg" ]; then
      file=$(ls "$ROOT/docs/packages/${pkg}_"*.md 2>/dev/null | head -1)
      if [ -z "$file" ]; then
        say "no package $pkg. Packages are 1 to 6; run 'bloodride onboard' to see them."
        exit 1
      fi
      say "your brief: $file"
      say "read it, then: bloodride check $pkg"
      sed -n '1,12p' "$file"
      exit 0
    fi
    say "This is a team repository. Read, in this order:"
    say "  1. AGENTS.md              what the system is, and the four things we never do"
    say "  2. docs/AGENT_PLAYBOOK.md how to work here, including mistakes that already happened"
    say "  3. your package brief     bloodride onboard <number>"
    say ""
    say "Packages:"
    ROOT="$ROOT" python3 -c "
import json, os, pathlib
spec = json.loads((pathlib.Path(os.environ['ROOT']) / 'docs' / 'packages.json').read_text())
for number, pkg in sorted(spec['packages'].items()):
    who = pkg.get('owner_person') or pkg['owner']
    print('  %s  %s' % (number, pkg['title']))
    print('     %s' % who)
"
    say ""
    say "Then: bloodride dev      (to run it)   or   bloodride demo (containers)"
    ;;
  status)
    say "ports"
    say "  api  $API_URL"
    say "  web  $WEB_URL"
    if [ -f "$PORTS_FILE" ]; then
      say "  (read from bloodride/.ports, written by bloodride dev; API_URL and WEB_URL override it)"
    fi
    say "containers"
    if [ -f "$LOCAL_DB" ]; then
      echo "  database $BLOODRIDE_DB_CONTAINER (port $BLOODRIDE_DB_PORT): $(docker inspect -f '{{.State.Status}}' "$BLOODRIDE_DB_CONTAINER" 2>/dev/null || echo 'not created yet')"
    else
      "${COMPOSE[@]}" ps 2>/dev/null || true
    fi
    say "services"
    curl -sS --max-time 2 -o /dev/null -w "  api  %{http_code}\n" "$API_URL/api/health" || echo "  api  down"
    curl -sS --max-time 2 -o /dev/null -w "  web  %{http_code}\n" "$WEB_URL" || echo "  web  down"
    ;;
  stop|down)
    if ! "${COMPOSE[@]}" down "${@:2}"; then
      say "the host Docker daemon refused to stop the containers. That is the machine, not the project."
      say "  sudo systemctl restart docker   (then run: bash $ROOT/start.sh stop)"
    fi
    ;;
  undocker)
    say "removing the compose stack (the database container used by 'dev' is left alone)"
    if ! "${COMPOSE[@]}" down --remove-orphans; then
      say "the host Docker daemon refused. One of these two, then run undocker again:"
      say "  sudo systemctl restart docker"
      say "  sudo docker compose -f $ROOT/bloodride/docker-compose.yml --project-directory $ROOT/bloodride down --remove-orphans"
      exit 1
    fi
    say "done. Ports 8000 and 3000 are free; run: bloodride dev"
    ;;
  restart)
    "${COMPOSE[@]}" restart 2>/dev/null || say "restart refused: sudo systemctl restart docker, or sudo docker compose -f $ROOT/bloodride/docker-compose.yml --project-directory $ROOT/bloodride restart"
    wait_healthy || exit 1
    say "restarted; open $URL"
    ;;
  rebuild)
    "${COMPOSE[@]}" down --remove-orphans 2>/dev/null || say "stop refused: sudo systemctl restart docker, then run rebuild again"
    MIGRATE_SEED="${MIGRATE_SEED:-1}" "${COMPOSE[@]}" up -d --build || exit 1
    wait_healthy || exit 1
    say "open $URL"
    ;;
  *)
    say "unknown action: ${1}"
    sed -n '2,18p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
