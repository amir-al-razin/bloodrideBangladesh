#!/usr/bin/env bash
# The only command anyone needs, from any terminal, in any folder:
#
#   bash /full/path/to/bloodrideBangladesh/start.sh demo     the demo, with sample data, in containers
#   bash /full/path/to/bloodrideBangladesh/start.sh dev      daily development, reloads as you edit
#   bash /full/path/to/bloodrideBangladesh/start.sh check    the checks that decide if work is done
#   bash /full/path/to/bloodrideBangladesh/start.sh status   what is running right now
#   bash /full/path/to/bloodrideBangladesh/start.sh stop     stop the containers
#   bash /full/path/to/bloodrideBangladesh/start.sh restart   stop and start again, same data
#   bash /full/path/to/bloodrideBangladesh/start.sh test     the test suite only
#
# It finds the repository by itself, so the current folder never matters. Any AI agent should read
# AGENTS.md first and run `start.sh check` before saying anything is finished.
set -uo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
COMPOSE=(docker compose -f "$ROOT/bloodride/docker-compose.yml" --project-directory "$ROOT/bloodride")
URL=http://localhost:3000

say() { printf '\n%s\n' "$*"; }

wait_healthy() {
  for _ in $(seq 1 60); do
    if curl -sS --max-time 2 -o /dev/null http://localhost:8000/api/health; then
      say "api is up"
      return 0
    fi
    sleep 2
  done
  say "the api did not come up. Look at: ${COMPOSE[*]} logs api"
  return 1
}

case "${1:-status}" in
  demo|up)
    say "starting the containers (first run builds the images, about three minutes)"
    if [ "${1}" = "demo" ]; then export MIGRATE_SEED=1; fi
    "${COMPOSE[@]}" up -d --build || exit 1
    wait_healthy || exit 1
    say "open $URL  ·  demo logins are in AGENTS.md"
    ;;
  dev)
    exec bash "$ROOT/bloodride/run.sh" "${@:2}"
    ;;
  check)
    exec bash "$ROOT/bloodride/scripts/preflight.sh" "${2:-}" --full
    ;;
  test)
    exec bash "$ROOT/bloodride/scripts/test.sh" "${@:2}"
    ;;
  status)
    say "containers"
    "${COMPOSE[@]}" ps 2>/dev/null || true
    say "services"
    curl -sS --max-time 2 -o /dev/null -w "  api  %{http_code}\n" http://localhost:8000/api/health || echo "  api  down"
    curl -sS --max-time 2 -o /dev/null -w "  web  %{http_code}\n" "$URL" || echo "  web  down"
    ;;
  stop|down)
    if ! "${COMPOSE[@]}" down "${@:2}"; then
      say "the host Docker daemon refused to stop the containers. That is the machine, not the project."
      say "  sudo systemctl restart docker   (then run: bash $ROOT/start.sh stop)"
    fi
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
    sed -n '2,17p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
