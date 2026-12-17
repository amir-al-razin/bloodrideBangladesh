# AGENTS.md

**Start with one command.** It works from any terminal, in any folder, and it tells you what to read next:

```bash
bloodride onboard          # the packages, and who holds each one
bloodride onboard 4        # your brief: your files, your first tasks, your judgement tasks
bloodride check 4          # the gate: PREFLIGHT PASSED, or the reason it is not
```

If `bloodride` is not on this machine: `bash /path/to/bloodrideBangladesh/start.sh onboard`, same thing.
Each package has its own file in `docs/packages/`, generated from `docs/packages.json`, so the ownership
list and the briefs cannot disagree.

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

1. **No donor's phone number is ever shown to a family, or before a rider accepts.** Families use
   masked messages and a human ops relay only. An assigned, vetted rider receives a one-tap call
   number strictly during pickup (`en_route` before `pickup_at`) so they do not text while riding;
   it disappears from the payload automatically once pickup is confirmed (replaced by masked VoIP
   when budget allows).
2. **No reason is typed next to a donation outcome.** Staff press Donated, Not today, or Cannot accept.
   The blood bank's doctor talks to the donor. No disease name is ever stored: only a verdict.
3. **No money to a donor, ever.** Blood is free. The family pays the ride. A reward in taka turns this
   into the thing it exists to replace.
4. **No automatic approval of a slip.** A person at the blood bank checks it.

`docs/DECISIONS.md` records every decision like this, each with the reason and what we refused. Read it.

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

One entry point, from any terminal, in any folder. It finds the repository itself, so there is no
folder to be in and no `cd` to get wrong:

If this machine has the helper installed (`ln -s /path/to/bloodrideBangladesh/start.sh ~/.local/bin/bloodride`),
the same thing is:

```bash
bloodride demo        # containers, sample data
bloodride dev         # development, reloads
bloodride check 4     # the checks for package 4
bloodride status      # is it up, and does it answer
bloodride restart     # when the API has stopped answering
```

The long form always works, and the action always follows the script name. `demo` on its own is not a
command, and `command not found: demo` means the script name was lost in the paste:

```bash
bash /path/to/bloodrideBangladesh/start.sh dev       # use this. Reloads as you edit, picks free ports
bash /path/to/bloodrideBangladesh/start.sh demo      # containers, only for a demo or a deploy
bash /path/to/bloodrideBangladesh/start.sh check 4    # the checks that decide whether work is done
bash /path/to/bloodrideBangladesh/start.sh status    # what is running, and whether it answers
bash /path/to/bloodrideBangladesh/start.sh stop      # stop the containers
```

Whichever way you run it, the same three checks prove it: `phase1_flow.sh`, `contract_check.sh`,
`web_check.sh`. If your stack is on other ports, pass `API_URL`, `WEB_URL` and `CONTRACT_API` rather than
editing the scripts.

`dev` prints the two ports it picked, so a stuck container or another project can never block you. `demo`
ends with the API on :8000 and the website on :3000, and is only needed when you want the system to look
exactly like a deployment. `dev` needs Python, Node and Docker
on the machine; `demo` needs only Docker. Use `demo` for a lab, a deploy, or a laptop that fights with
Node; use `dev` when you are changing code, because it reloads.

Known traps, all of them in `docs/DOCKER.md`: the compose database is on **5434** on purpose (`dev` owns
5433), and if `docker compose down` answers `permission denied` the host daemon is stuck, not the project:
`sudo systemctl restart docker`.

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
