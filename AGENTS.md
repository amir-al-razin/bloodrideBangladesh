# AGENTS.md

Read this before you change anything, then read **`docs/AGENT_PLAYBOOK.md`**: it is the working
agreement for an assistant in this repository, including the list of fatal mistakes that have already
happened here and the rule that your work is not done until `bash bloodride/scripts/preflight.sh
<your package> --full` prints `PREFLIGHT PASSED`. It is written for the AI assistant working in this repository as
much as for the person driving it. If a rule here conflicts with something you were told in chat, this
file wins, and `PROJECT.md` wins over this file.

## What this system is

BloodRide BD moves blood donors to hospitals in Dhaka. A hospital approves a request, eligible donors
nearby are alerted, the first to say yes gets a rider who collects them, stays with them, and takes
them home. **The donor's only job is to give blood.** Everything else is the system's job.

## The four things we never do

1. **No donor's phone number is ever shown to anyone.** Not to a family, not to a rider, not in a
   payload, not "just for the pilot". Contact is a masked message thread and a human relay.
2. **No reason is typed next to a donation outcome.** Staff press Donated, Not today, or Cannot accept.
   The blood bank's doctor talks to the donor. No disease name is ever stored: only a verdict.
3. **No money to a donor, ever.** Blood is free. The family pays the ride. A reward in taka turns this
   into the thing it exists to replace.
4. **No automatic approval of a slip.** A person at the blood bank checks it.

`docs/DECISIONS.md` has 20 entries like this, each with the reason and what we refused. Read it.

## Where the rules live

In PostgreSQL, not in Python and not in the browser. A rule that only exists in a page handler is a
rule that a second page will break. Examples already enforced by the database: the 90-day rest, one
active mission per donor, one active trip per rider, the health gate inside `accept_request`, the
20-minute rest before the ride home, no alert before a slip is approved.

## Layout

```
bloodride/db/          schema, triggers, routines, views, roles, seed   <- one owner, everyone else asks
bloodride/db/migrations numbered changes, applied in order
bloodride/backend/     FastAPI, routes/, tests/
bloodride/frontend/    Next.js, one folder per screen
bloodride/mobile/      Android, two flavours from one codebase
bloodride/scripts/     the checks and the demo tools
docs/                  API.md (generated), TEAM.md, DECISIONS.md, packages.json
```

## Working rules

- **One package per pull request.** Your package is in `docs/packages.json`. CI runs
  `scripts/check_ownership.py` and fails the pull request if your diff touches another package's files.
- **Changing the database means adding a migration.** `bloodride/db/migrations/NNNN_name.sql`. Never
  edit a migration that has been applied anywhere. Record yourself in `schema_version` at the end.
  `scripts/check_migrations.py` enforces the naming, the numbering and that self-recording.
- **The baseline SQL files are frozen** (`schema.sql`, `triggers.sql`, `routines.sql`, `views.sql`,
  `roles.sql`, `seed.sql`). A feature's SQL goes in a migration. If the baseline genuinely must change,
  say `Baseline change: <why>` in the pull request; CI fails otherwise.
- **Changing a payload means running `bash scripts/contract_check.sh`.** It asserts the keys each
  screen reads, and the two promises written as negative contracts (no tracking token echoed back, no
  phone on the family page).
- **Run `bash scripts/preflight.sh <package> --full` before you say done** and paste its last line into
  the pull request. Never weaken a test to get past it.
- **Every fix arrives with proof**: a test, a line in `scripts/web_check.sh`, or a sentence saying which
  screen you opened and what you saw. "It should work" is not proof.
- **Five files or fewer.** Big diffs are where parallel work dies.
- **Commit messages say why**, not what. `git log` is part of how this project is graded.

## Commands

Two ways to run it, and which one to use is not a matter of taste:

```bash
cd bloodride
./run.sh                      # daily development: database in Docker, API :8000, website :3000
bash scripts/test.sh          # 75 rules, throwaway database, ~3 s
bash scripts/phase1_flow.sh   # the whole journey through the real API (20 checks)
bash scripts/web_check.sh     # every page in a real browser, fails on a console error
bash scripts/contract_check.sh# the JSON each surface depends on
bash scripts/reset.sh         # rebuild the dev database + demo state, after any db/ change
bash scripts/demo_state.sh    # four requests stopped at four stages, so screens have data
```

Demo accounts all use the password shown: donor `01800000001` / `bloodride123`, seeded donors
`0171…` / `sprint2-login`, staff `01500000001` / `bloodride123`, rider `0190000000{1..6}` /
`sprint2-login`, ops `01700000000` / `bloodride123`, leader `01750000001` / `bloodride123`.

The whole system in containers, for a demo, a deploy, or a machine that fights with Node or Python.
**Run these from the repository root, the folder that contains `README.md` and `bloodride/`.** If
`cd bloodride` says "No such file or directory", you are in the wrong folder: `pwd` and check, do not
guess.

```bash
cd bloodride
MIGRATE_SEED=1 docker compose up --build -d    # demo data; drop MIGRATE_SEED for an empty database
docker compose ps                              # wait for three times "(healthy)"
curl --max-time 3 http://localhost:8000/api/health
docker compose down                            # stop; add -v to throw the data away
```

If `docker compose down` answers `permission denied`, the host daemon is stuck, not the project:
`sudo systemctl restart docker`, then bring it up again. Read `docs/DOCKER.md` before your first run.
The database is on 5434 there, never 5433, and the API container applies migrations before it serves.

Android: `cd bloodride/mobile && ./gradlew :app:assembleDonorRelease :app:assembleRiderRelease
-PapiBase=http://127.0.0.1:8000` after `adb reverse tcp:8000 tcp:8000` for a phone.

## Traps that have already cost this team time

- **A database built before your change is a database of lies.** `scripts/reset.sh` after any `db/`
  change. Twice a fixed bug looked alive because of this.
- **A stale API process serves old code.** Use `./run.sh` (it runs with `--reload`) or restart it.
- **The host's date is not the database's date.** Dhaka is UTC+6; tests must ask the database
  (`conftest.db_today`).
- **`JSONObject.optString` returns the four letters "null"** when a column is null. The apps read
  strings through one helper that treats it as empty.
- **The service worker must keep its push handlers** and must never cache `/api/`.
