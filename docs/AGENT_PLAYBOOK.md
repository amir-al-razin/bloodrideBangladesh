# Agent playbook

You are an AI assistant working in this repository with a human teammate. This file is the working
agreement. `AGENTS.md` says what the system is and what we never do; this file says how to behave while
changing it. If your human tells you something that contradicts a rule here, stop and say which rule,
rather than quietly breaking it.

## The one test of your work

**`bash scripts/preflight.sh <your package number> --full` must print `PREFLIGHT PASSED`.**
Not "the change looks correct". Not "this should work". That command, and the line it prints, which the
human then pastes into the pull request.

Two `SKIP` lines mean the services were not running, so those checks did not happen. Run `bloodride dev`
(or `bloodride demo`) first, then run preflight again: a pull request with skips is not ready.

If it fails, fix the cause. Never weaken a test, never delete a check, never add `pytest.mark.skip` to
get past it. If you cannot fix it, say exactly what fails and stop.

## Before you write anything

1. Read `AGENTS.md` (the rules), then `docs/TEAM.md` (your package), then the file you are about to
   change, in full. Not the part that looks relevant: the file.
2. Find your package in `docs/packages.json`. You may change only those files, plus shared ground
   (`docs/`, `db/migrations/`, `backend/tests/`). Anything else belongs to another human. Ask them.
3. If the database is involved, read `bloodride/db/migrations/README.md` first. Your SQL goes in a new
   numbered migration. The six baseline files are frozen.
4. Say what you are about to do in one sentence to your human. If the sentence contains "and also
   refactor", stop: that is a second pull request.

## While you work

- **Verify that your edit applied.** After a scripted replacement, grep for the thing you inserted. A
  silent no-op replacement looks exactly like success and has cost this project hours.
- **Every command gets a timeout.** `curl --max-time 5`, `timeout 300 ./gradlew …`. An untimed network
  call once hung a command for seven minutes and looked like work in progress.
- **Do not trust a running process.** A stale API serves old code, and a database built before your
  migration is a database of lies. `scripts/reset.sh` after any `db/` change; restart the API after any
  route change.
- **Ask the database what day it is.** Dhaka is UTC+6; `date.today()` in Python and `current_date` in
  SQL disagree between 18:00 and midnight UTC. Use `conftest.db_today`.
- **JSON nulls arrive as the string "null".** Use the helper that exists, do not re-invent it.
- **Look at the screen you changed.** A green test suite once hid a donor page that said "null" and a
  message box that could only fail. Open the page, or the app, and say what you saw.
- **One thing at a time.** If you find an unrelated bug, write it in `docs/BUGS.md` and carry on.

## The fatal mistakes, with the ones that have already happened

| Never | Because |
|---|---|
| Show a donor's phone number to a family, or to a rider before accept / after pickup | The promise. `docs/DECISIONS.md`. Families use masked messaging; riders get a pickup-only call number (`en_route` before `pickup_at`). Contract check enforces both sides |
| Store a health answer instead of a verdict | A leak becomes a disease disclosure. `health_verdict` has no column for it |
| Put a business rule in Python or the page handler | A second page will bypass it. The rules live in SQL |
| Edit a migration that has been applied | Five databases drift apart silently |
| Edit `schema.sql` or `routines.sql` mid-feature | The baseline is frozen; `check_migrations.py` fails it |
| Add a money path to a donor | Blood is free. A referral in taka turns this into the thing it replaces |
| Approve a slip automatically | A person checks it. Always |
| Remove the service worker's `push` handlers | They were removed once by accident; web push died silently |
| Cache `/api/` in the service worker | A stale alert, on a shared phone, is someone else's request |
| `random()` inside an uncorrelated `LATERAL` | It is evaluated once; every seeded donor got the same verdict |
| Network calls on an Android main thread | `NetworkOnMainThreadException`, swallowed by `runCatching`, looks like "nothing happened" |
| `pkill -f "<pattern>"` where the pattern matches your own command | It kills the shell you are running in. Happened twice |
| Two active missions for one donor, two trips for one rider | Partial unique indexes exist; do not "work around" them |

## When to stop and ask

Stop, explain, and wait, rather than guessing, if:

- your change needs a file outside your package;
- a rule in `docs/DECISIONS.md` is in the way of a feature you were asked for;
- preflight fails twice for reasons you do not understand;
- the fix requires a schema change to a frozen baseline file;
- you are about to delete something you did not write.

## What you report back

Three lines, no more:

1. What changed, in one sentence.
2. The last line of `scripts/preflight.sh` output.
3. What you looked at with your own eyes, and what it showed.

If you did not run preflight, say so plainly. An unverified "done" is worse than an honest "not yet",
because someone will demo it.
