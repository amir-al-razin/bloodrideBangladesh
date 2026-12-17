# Working in this repository as a team

Six people, three jobs: three **builders**, one **integrator** (merges, reviews SQL, runs the release),
one **adversary** (breaks it on purpose). There are four surfaces and three builders, so one builder holds
two of them until the sixth member is back in two days. **Nothing is paused while we wait.**

## The rules, in the order they will bite you

1. **One branch, one pull request, one package.** No direct pushes to `main`. `main` is what we demo.
2. **CI must be green.** The full `pytest` suite on a throwaway database, the website's types, lint, and build, both Android
   flavours compiled, the migration shape, the Compose/Caddy stack validation, and the file ownership. Red means it does not go in.
3. **Five files or fewer per pull request.** Big diffs are where parallel work dies.
4. **SQL goes in a new numbered migration.** `bloodride/db/migrations/NNNN_name.sql`. The six baseline
   files are frozen; editing one requires `Baseline change: <why>` in the pull request body.
5. **A route's shape is a contract.** Change it and update `docs/API.md` in the same pull request
   (`backend/.venv/bin/python scripts/api_doc.py`), and say it out loud.
6. **Every fix arrives with proof**: a test in `backend/tests/`, a line in `scripts/web_check.sh`, or a
   sentence saying which screen you opened and what you saw.
7. **Run `bash scripts/preflight.sh <package> --full` before you say done** and paste its last line into
   the pull request. Never weaken a test to get past it.
8. **The preflight line is the floor, not the bar.** It proves nothing broke. It does not prove the work is
   good, and an agent can satisfy it without thinking. Each package has a judgement section in
   `docs/HANDOUT.md`: watching a real person, deciding a policy, defending a number. Those are what a viva
   asks about, and no agent can do them for you.
9. **`bash scripts/reset.sh` after pulling anything that touches `db/`.** A database built before your
   pull is a database of lies. This has cost us twice.

## Getting it running (once)

```bash
git clone git@github.com:amir-al-razin/bloodrideBangladesh.git
cd bloodrideBangladesh/bloodride
./run.sh                      # database in Docker, API on :8000, website on :3000
```

That is the whole setup: it creates the Python environment, installs the website's packages and builds
the sample database. `bash scripts/test.sh` provisions everything it needs by itself if you only want
the tests.

Every day, before you start: `git pull && bash scripts/reset.sh`.

| Command | What it proves |
|---|---|
| `bash scripts/preflight.sh 3 --full` | everything below, in one line you can paste |
| `bash scripts/test.sh` | all `pytest` rules still hold (rebuilds a throwaway DB first) |
| `bash scripts/phase1_flow.sh` | the whole journey through the real API (end-to-end flow) |
| `bash scripts/web_check.sh` | all web routes render, no console errors, plus realtime SSE check |
| `bash scripts/contract_check.sh` | the JSON each screen reads still has its keys |
| `bash scripts/reset.sh` | rebuild the dev database and the demo state |
| `bash scripts/demo_state.sh` | four requests stopped at four stages |

## The shape of the team

| Job | People | Surface | Package |
|---|---|---|---|
| **Builder A** | 1 | Donor: app, alerts, health, limits, certificate | 4 |
| **Builder B** | 1 | Rider: app, dispatch, trip, the map dot | 3 |
| **Builder C** | 1 | Hospital side, **and** family, ops and the leader console | 2 + 5 |
| **Integrator** | 1 | merges everything, reviews every piece of SQL, runs the release, holds the demo state | 1 |
| **Adversary** | 1 | breaks it on purpose, one check per break, keeps `docs/BUGS.md` | 6 |

### The fourth surface is held, not parked

Package 5 (family, ops, leader console) is assigned to **builder C** from day one. It is not frozen, not
waiting, and it ships with the rest: the family pages are what a patient's brother actually sees, so
they cannot be the thing we get to later.

Why C: their work is web only (no app), and family plus ops are the other ends of the counter C already
owns. One person, one mental model of a request from three sides.

When the sixth member returns, they take package 5 whole. That is one line in `docs/packages.json` and
one pull request:

```bash
# fill the github handle of package 5, then:
python3 bloodride/scripts/gen_codeowners.py
```

Nothing else moves, no branch is thrown away, and no work restarts. Their first two days are the tasks
listed under package 5 below, which C will have started; they pick up where C leaves off.

### The load is not equal, and that is why the release is the integrator's

A and B each carry an app and a server side. C carries three surfaces, all web, which is a comparable
load. So the rehearsal does not fall on C as well: **the integrator runs the release with the adversary**
the day before a demo - `reset.sh`, `phase1_flow.sh`, `web_check.sh`, then the demo itself. The person
who merges everything is the person who already knows what changed.

### The integrator's four questions about every piece of SQL

Not "is this good SQL" in the abstract. Exactly these:

1. Does it contradict a decision in `docs/DECISIONS.md`? (no numbers shown, no reason typed, no money to
   a donor, no automatic approval)
2. Is the rule enforced in the database, or did it slip into Python where the next page will bypass it?
3. Is there a test that fails if this rule is deleted?
4. Does it lock the row it must lock, and write an audit row where one is owed?

And one habit: **never merge on a description.** Pull the branch, run `preflight.sh <n> --full`, then
open the screen yourself.

### The adversary's job

Not running other people's tests. Their success is measured in things they broke on purpose:

- cancel a trip mid-ride, let an alert expire, replay a used code, answer a request someone already
  filled, open a closed link, press back at the wrong moment, kill the app mid-poll, pause a donor who
  has a live mission;
- for each one, add the line to `scripts/phase1_flow.sh` or `scripts/web_check.sh` that would have caught
  it, and log it in `docs/BUGS.md`.

### What to send each person

> You own **<surface>**. Read `AGENTS.md`, then `docs/AGENT_PLAYBOOK.md`, then this file.
>
> Your assistant reads those too, and they outrank anything either of you decides in chat. Your work is
> done when `bash scripts/preflight.sh <package> --full` prints `PREFLIGHT PASSED`, and you paste that
> line into the pull request.
>
> You may change only your package's files in `docs/packages.json`, plus shared ground
> (`db/migrations/`, `backend/tests/`, `docs/`). SQL for your feature is a new numbered migration; its
> test goes in `backend/tests/`. CI fails a pull request that edits the frozen baseline or another
> package.
>
> The integrator merges. Nobody else merges, including when the change is obviously fine.
>
> Packages 2 and 5 (hospital side, and family/ops/leader) are one person's for now, because we are one
> builder short for two days. If your task needs a change there, ask that person; that is cheaper than
> two people half-owning the family's pages.

## The builder surfaces

### Donor - the whole donor story
**Files:** `backend/app/routes/alerts.py`, `donors.py`, `frontend/app/donor/`, `frontend/app/alert/`,
`mobile/.../ui/DonorApp.kt`
**Done means:** alerted only inside their own limits, answer with the health gate in the way, the journey
drawn as steps, a certificate afterwards, and no number of theirs ever leaves the server.

First tasks:
- The two pre-accept questions before every yes (today they are asked at sign-up only).
- Quiet hours and distance on the first screen, not behind "change how often we may ask".
- A paused donor still sees the requests they already answered.
- The donor's alert page should say which circle the request came from.

### Rider - dispatch, trip, and the rider app
**Files:** `backend/app/routes/rider.py`, `frontend/app/rider/`, `mobile/.../ui/RiderApp.kt`, `data/Location.kt`
**Done means:** one trip at a time, checklist, both codes, rest countdown, ride home, and a dot on the
map for the family while the trip is open.

First tasks:
- The in-app map has never been seen drawing on a device. Screenshot it into `docs/evidence/`.
- A donor who cancels mid-ride should reach the rider immediately, not on the next poll.
- Location permission denied: say what the rider loses, and offer to ask again from the trip screen.
- Show both legs' fares and what the rider has earned this week.

### Hospital side - approvals and the counter
**Files:** `backend/app/routes/staff.py`, `frontend/app/staff/`
**Done means:** a blood bank approves a slip, confirms an arrival, presses one of three outcome buttons,
and is refused for another hospital's patients.

First tasks:
- A "new since you last looked" marker on the queue.
- The arrival code disappears when the trip closes, instead of sitting there.
- A rejected slip says who rejected it, and when.
- Make the overdue escalation visible on the page, not only in the ops list.

### Family, ops and the leader console - held by builder C until the sixth member returns
**Files:** `backend/app/routes/track.py`, `ops.py`, `leader.py`, `frontend/app/track/`, `ops/`,
`certificate/`, `leader/`
**Do the first two, then hand over cleanly.** C starts the tasks below so nothing waits for a person;
the returning member continues them, with the branch and the notes already there.
**Done means:** a family follows a request, messages, asks for a call, reports misuse; the team sees
everything needing a human in one list; the reports add up.

First tasks:
- One line under each of the five reports saying what to do with that number.
- Ops "on call" numbers are read-only. Let the team add and remove them.
- A closed request stays readable for 24 hours, then says it has expired.
- Decide what the leader console does with a member who is on an active trip.

## Who to ask

| Question | Ask |
|---|---|
| "may I change this file?" | `docs/packages.json`, then the integrator |
| "is this SQL right?" | the integrator, with the four questions above |
| "is this the same on the phone?" | the donor or rider builder, they have the build command |
| "does this page look right?" | the adversary, they own `web_check.sh` |
| anything about the promise | `PROJECT.md`, then `docs/DECISIONS.md`, then the group |

## What we never do, ever

- No donor phone number in any response, page or app. The contract check enforces it.
- No reason typed next to a donation outcome. A button, not a diagnosis.
- No money to a donor. Blood is free; the family pays the ride.
- No automatic approval of a slip. A person checks it.
