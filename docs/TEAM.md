# Working in this repository as a team

Six packages, one owner each, so two people never edit the same file. Read this before your first
branch. The hand-out message and each role's first week are at the bottom.

## The rules, in the order they will bite you

1. **One branch, one pull request, one package.** No direct pushes to `main`. `main` is what we demo.
2. **CI must be green.** It runs the 75 tests on a throwaway database, the website's types and build,
   and compiles both Android flavours. Red means the change does not go in, whatever the deadline.
3. **Five files or fewer per pull request.** Big pull requests are where parallel work dies.
4. **Only the database owner edits `bloodride/db/`.** Everyone else opens an issue or a small PR that
   touches one procedure. Say what you need in the group first.
5. **A route's shape is a contract.** If you change a request or response, update `docs/API.md` in the
   same PR (regenerate with `backend/.venv/bin/python scripts/api_doc.py`) and say it out loud.
6. **Every fix arrives with proof**: a test in `backend/tests/`, or a line in `scripts/web_check.sh`,
   or a sentence saying which screen you looked at and what you saw.
7. **`bash bloodride/scripts/reset.sh` after pulling anything that touches `db/`.** The SQL files build
   a database from empty; a database built before your pull is a database of lies. This has cost us
   twice already.
8. **Never mix packages in one PR.** If you need a change in someone else's file, ask them.

## Getting it running (once)

```bash
git clone git@github.com:amir-al-razin/bloodrideBangladesh.git
cd bloodrideBangladesh/bloodride
./run.sh                      # database in Docker, API on :8000, website on :3000
```

That is the whole setup. It creates the Python environment, installs the website's packages, builds
the sample database. If you only want to run the tests, `bash scripts/test.sh` provisions everything
it needs by itself.

Every day, before you start: `git pull && bash scripts/reset.sh`.

| Command | What it proves |
|---|---|
| `bash scripts/test.sh` | the 75 rules still hold (fast, ~3 s) |
| `bash scripts/phase1_flow.sh` | the whole journey works through the real API (needs `./run.sh`) |
| `bash scripts/web_check.sh` | all 13 website pages render, with no console errors |
| `bash scripts/demo_state.sh` | four requests stopped at four stages, so screens have data |
| `bash scripts/reset.sh` | rebuild the dev database + demo state |
| `bash scripts/explain.sh` | index before/after, for the report |
| `bash scripts/contract_check.sh` | the JSON each screen depends on still has its keys |

## The five packages

### 1. The database is shared; one person holds the review duty (rotates each slice)
**Nobody owns the schema, because everybody needs it.** Each feature owner writes the SQL for their own
feature, because they are the one who understands it. Two things make that safe instead of chaotic:

- **`db/migrations/` is open to everyone.** A change is a new numbered file, never an edit to a shared
  one. Two people can add a migration on the same day and neither blocks the other.
- **The baseline files are frozen**: `schema.sql`, `triggers.sql`, `routines.sql`, `views.sql`,
  `roles.sql`, `seed.sql`. Changing one means the pull request body says `Baseline change: <why>`, and
  the rotating SQL reviewer approves it. CI fails otherwise.

The rotating reviewer holds this duty **for one slice only, alongside their own feature**, then hands it
on. Their job is four questions, not writing anyone's SQL:

1. Does this contradict a decision in `docs/DECISIONS.md`? (no numbers shown, no reason typed, no money
   to a donor, no automatic approval)
2. Is the rule enforced in the database, or did it slip into Python?
3. Is there a test that fails if this rule is deleted?
4. Does it lock the row it has to lock, and does it write an audit row where one is owed?

First tasks (for whoever holds the duty this slice):
- Move the next three rule changes into migrations as worked examples for the others.
- Add a test for every rule that has none: the quarterly re-check, a second arrival on one mission,
  `book_car` on a mission that already has a rider.
- Make the seed produce identical rows twice (`setseed` is there; prove it by diffing two builds).

### 2. Hospital side - owner: staff page + counter
**Files:** `backend/app/routes/staff.py`, `frontend/app/staff/`
**Done means:** a blood bank can approve a slip, confirm an arrival, and press one of three outcome
buttons, and every action is refused if it belongs to another hospital.

First tasks:
- The queue currently refreshes every 10 s. Add a clear "new since you last looked" marker.
- Show the donor's arrival code time out after the trip closes, instead of leaving a stale code.
- A slip that staff rejected should say who rejected it, and when, in the recent list.
- Overdue reminders: make the escalation visible on the page, not only in the ops list.

### 3. Rider - owner: dispatch, trip, rider app
**Files:** `backend/app/routes/rider.py`, `frontend/app/rider/`, `mobile/.../ui/RiderApp.kt`, `data/Location.kt`
**Done means:** a rider can take a trip, tick the checklist, use both codes, see the rest countdown,
take the donor home, and close the trip, and can never be given two trips at once.

First tasks:
- The in-app map has never been seen on a device. Open it, screenshot it, put it in `docs/evidence/`.
- Location permission denied: the trip screen says so. Make the app ask again from that screen.
- If the donor cancels while the rider is en route, tell the rider immediately (today it waits for
  the next poll).
- Show the fare for both legs on the trip, and what the rider has earned this week.

### 4. Donor - owner: alerts, health, limits, donor app
**Files:** `backend/app/routes/alerts.py`, `donors.py`, `frontend/app/donor/`, `frontend/app/alert/`, `mobile/.../ui/DonorApp.kt`
**Done means:** a donor is alerted only inside their own limits, can answer with the health gate in
the way, sees the journey as steps, and gets a certificate afterwards.

First tasks:
- Two pre-accept questions before every yes (slice 3 still asks them on sign-up only).
- The donor's own alert page should show which circle the request came from.
- Quiet hours and distance should be settable on the first screen, not buried behind "change how
  often we may ask".
- A donor who paused alerts should still see the requests they already answered.

### 5. Family, ops and the leader console - owner: the person closest to the promise
**Files:** `backend/app/routes/track.py`, `ops.py`, `leader.py`, `frontend/app/track/`, `ops/`, `certificate/`, `leader/`
**Done means:** a family can follow a request, message, ask for a call, report misuse; the team sees
everything that needs a human in one list; the reports add up.

First tasks:
- The five reports have numbers but no explanation. Add one line under each saying what to do with it.
- Ops "on call" numbers are read-only. Let the team add and remove them.
- A closed request should keep its page readable for 24 hours, then say it has expired.
- The leader console cannot yet remove a member who is on an active trip. Decide what should happen.

## Who to ask

| Question | Ask |
|---|---|
| schema, a rule, a trigger | package 1 owner |
| a route's shape | whoever owns that route, and update `docs/API.md` |
| "is this the same on the phone?" | package 3 or 4 owner, they have the build command |
| "does this page look right?" | package 5 owner, they own `web_check.sh` |
| anything about the promise (what we never do) | read `PROJECT.md` first, then the group |

## What we do not do, ever

- No donor phone number in any response, any page, any app. `docs/DECISIONS.md` has 18 entries like
  this; read them before proposing a feature that sounds efficient.
- No reason typed next to a donation outcome. Staff press a button, not a diagnosis.
- No money to a donor. Blood is free, the family pays the ride.
- No auto-approval of a slip. A person checks it.


### 6. Test and release - owner: the adversarial one
**Files:** `scripts/`, `backend/tests/`, `AGENTS.md`
**This is not the person who runs the tests other people wrote.** Their success is measured in things
they broke on purpose, and in the check they added afterwards. They also own the demo: the state of the
database when it is shown to a lab instructor is their responsibility.

First tasks:
- `web_check.sh` covers 13 pages. Add the failure cases: a wrong tracking link, a closed link, a donor
  who is paused, a hospital with an empty queue.
- `phase1_flow.sh` covers the happy path. Add one hostile run: cancel a trip mid-ride, let an alert
  expire, replay a used code, answer a request someone else already filled.
- Add `contract_check.sh` to the release ritual and list every contract line in `docs/TEAM.md`.
- Keep a `docs/BUGS.md` with what is broken, what it takes to see it, and who owns it.

---

## The hand-out message

Send this, one per person, with their number filled in:

> You own **package N: <name>**. Read `AGENTS.md` first, then `docs/TEAM.md`, then
> `bloodride/db/migrations/README.md` if you touch the database.
>
> You may change only the files listed under your package in `docs/packages.json`. CI fails your pull
> request if it touches anything else, and tells you whose file it was. That is not a punishment, it is
> how six people work at once without breaking each other.
>
> Start with `cd bloodride && ./run.sh`, then `bash scripts/test.sh` (75 tests, 3 seconds). Your first
> pull request should be one of the "first tasks" in your section: small, with a test or a page check,
> under five files. Ask for review from the person named next to you.
>
> Your assistant reads `AGENTS.md` too. If it suggests something the file forbids, the file wins.

| Reviewer pairs | |
|---|---|
| 1 database checks | 3 hospital and 4 donor (they write the SQL those two call) |
| 2 hospital checks | 5 family (same counter, two sides) |
| 3 rider checks | 4 donor (both apps, shared mobile conventions) |
| 5 family checks | 2 hospital (the two ends of one request) |
| 6 test checks | everyone, and nobody merges without them green |
