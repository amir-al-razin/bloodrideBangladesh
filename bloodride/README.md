# BloodRide: the app

What works today: **a request goes in, the hospital approves it, nearby donors are alerted, a donor says yes.** For the whole plan and what comes next, read [`../PROJECT.md`](../PROJECT.md) first.

Stack: PostgreSQL + PostGIS (database), FastAPI (Python API), Next.js (website).

## Run it

**Linux or Mac** (needs Docker, Python 3.12+, Node 20+):

```bash
./run.sh            # fresh database with sample data, then API + website
./run.sh --keep     # keep last run's data
```

**Windows** (needs PostgreSQL 18 with PostGIS, Python 3.12+, Node 20+; see "Windows setup" below):

```powershell
.\run.cmd           # or: .\run.cmd -Keep
```

Then open **http://localhost:3000**.

## Demo accounts

All use the password **`bloodride123`**.

| Who | Phone | What they do |
|---|---|---|
| Dhaka Medical College blood bank | 01500000001 | Approves requests at that hospital |
| BMU blood bank | 01500000002 | Same, for BMU |
| Square Hospital blood bank | 01500000003 | Same, for Square |
| Demo Donor One (AB−) | 01800000001 | Gets alerts near Dhaka Medical |
| Demo Donor Two (AB−) | 01800000002 | Same |
| Rider IUT (volunteer) | 01900000001 | Picks up donors near Dhaka Medical, `/rider` (five more riders: 01900000002 to 06) |
| IUT circle leader | 01750000001 | `/leader`: members, availability, invite codes |
| Admin | 01700000000 | `/admin`, and approves for any hospital on `/staff` |

## Try the whole flow (5 minutes)

Use two browser windows. One is normal, the other is private, so each has its own sign-in.

1. **Family:** open `/request`, choose *Dhaka Medical College Hospital*, blood group **AB−**, 1 bag. Add any photo as the slip and send it. You land on the tracking page: "Waiting for the hospital to approve".
2. **Staff:** in the other window, open `/staff`, sign in as `01500000001`. The request is there with the slip photo. Press **Approve and alert donors**.
3. **Family's page** updates by itself: approved, donors alerted.
4. **Donor:** sign out of staff, open `/donor`, sign in as `01800000001`. The request is under *Requests*. Open it and press **I can donate**.
5. **Family's page** now shows the donor with a **Call** button.

Want a test slip? `backend/.venv/bin/python backend/tests/make_sample_slip.py slip.png`

## Pages

| Page | Who | What |
|---|---|---|
| `/` | Everyone | What BloodRide is |
| `/request` | Family | The request form. The QR poster opens `/request?hospital=<id>` |
| `/track/<link>` | Family | Live progress on a private link, and a masked message thread |
| `/staff` | Hospital staff | Approve or reject requests for their hospital |
| `/donor` | Donor | Sign up, sign in, alerts, health, history, settings |
| `/rider` | Rider | Go on duty, take a trip, the pickup and drop-off codes |
| `/alert/<id>` | Donor | One request: "I can donate" or "Not this time" |
| `/posters` | Hospital | Printable QR posters |
| `/admin` | BloodRide team | Live dashboard of all requests, hospitals and their staff logins, blocked phone numbers |
| `/ops` | BloodRide team | Everything that needs a human, in flight missions, and the five reports |
| `/leader` | Circle leader | Members, availability, invite codes, remove a member |
| `/certificate/<id>` | Donor | The certificate and the attendance letter, printable, and the next-day check-in |
| `mobile/` (Android) | Donor, rider | Two native apps from one codebase. See [`mobile/README.md`](mobile/README.md) |

## Circles, health, and masked contact

- A family may name a **circle** (a university, an area, a blood club) with a **family invite code**.
  With a valid code, round 0 alerts that circle first, before any distance round. Without one the
  claim is stored as unverified and no round 0 is sent.
- A donor joins a circle with a member invite code, or by an institute email domain. Membership is
  never taken on trust.
- The **health questionnaire** lives in `health_question` and its verdict in `health_verdict`.
  The answers the donor ticks are passed in, used once, and never written to any table.
  `accept_request` refuses a donor whose verdict is not "can donate today" (BR020).
- There is no "show my number" feature. Families and donors talk through short messages tied to the
  request, and the thread closes with the request.

## How the search works

- Round 0 (the family's circle) is sent by `send_circle_wave` and does not count as a distance round.
- Round 1 alerts up to 10 donors within **5 km** of the hospital, nearest first.
- If the request still needs donors 5 minutes later, the next round goes to **10 km**, then **20**, then **35**. A donor is never alerted twice for the same request.
- A donor is only alerted if they have the right blood group, are switched to "available", and are past their 90-day rest.
- All numbers are settings in `backend/.env`: `ALERT_RADII_KM`, `ALERT_BATCH`, `WAVE_MINUTES`.

## If the hospital doesn't approve in time

After 5 minutes for an emergency (15 urgent, 60 scheduled), the request is marked **overdue**:
- staff get a reminder
- every admin account gets an alert
- the request moves to the top of the staff page

An admin calls the blood bank and approves it from `/staff`, since admins can approve for any hospital. Nothing is approved automatically. The time limits are settings in `backend/.env`: `APPROVE_EMERGENCY_MIN`, `APPROVE_URGENT_MIN`, `APPROVE_SCHEDULED_MIN`.

## Checks

```bash
bash scripts/test.sh                             # 48 tests on a throwaway database
bash scripts/phase1_flow.sh                      # the whole phase 1 flow through the running site
bash scripts/explain.sh                          # index before/after, written to docs/evidence/
bash scripts/demo_state.sh                       # four real requests stopped at four different stages
bash scripts/test.sh                             # the way to run them: rebuilds a throwaway database first
cd backend && .venv/bin/python -m pytest -q     # 37 tests: approval rules, overdue fallback, race, 90 days, sign-in…
bash scripts/api_flow.sh                         # the whole flow through the running site
psql -h localhost -p 5433 -U postgres -d bloodride -f db/smoke_test.sql   # the flow in SQL, rolled back
```

On Windows, use `backend\.venv\Scripts\python` instead of `backend/.venv/bin/python`.

## Where the code is

| File | What | Owner |
|---|---|---|
| `db/schema.sql` | 19 tables | Saa'd |
| `db/seed.sql` | 3 hospitals with staff, 302 donors, demo accounts | Saa'd |
| `db/triggers.sql` | 90-day rule, **no alerts before approval**, audit trail, live updates | Razin |
| `db/routines.sql` | request, search, alert rounds, accept (row lock), approval, sign-in, sign-up | Mostafa, Farhan, Razin |
| `db/views.sql` | live progress, staff queue | Abir |
| `backend/app/routes/` | API: `requests`, `staff`, `alerts`, `donors`, `track`, `auth` | Mostafa, Farhan, Abir |
| `backend/app/search.py` | the widening search on a timer | Mostafa |
| `backend/app/notify.py` | browser notifications (and Telegram, parked) | Ayman |
| `frontend/app/` | one folder per page (table above) | Abir, Farhan, Ayman |
| `frontend/app/globals.css` | the design, matching bloodridebd.com | Abir |

## What the screens are

| Screen | Who | What it shows |
|---|---|---|
| `/request` | Family | The form, including an optional circle and family code |
| `/track/<token>` | Family | Progress, counts, the donor's first name, the rider, and the masked thread |
| `/staff` | Blood bank | The approval queue, then **the counter**: arrival code, Donated / Not today / Cannot accept |
| `/rider` | Rider | On duty, trips near you, the checklist, the three codes, the rest countdown, the ride home |
| `/donor` | Donor | Health verdict and date, requests, history with certificates, settings |
| `/alert/<id>` | Donor | One request, the health gate, the journey so far, the arrival code, the thread |
| `/ops` | BloodRide team | Everything needing a human, in-flight missions, the five reports, the car fallback |
| `/leader` | Circle leader | Members, availability, invite codes, remove a member |
| `/certificate/<id>` | Donor | Certificate, attendance letter, next-day check-in |

## Known limits

- Runs on a laptop only. Phones on the same Wi-Fi can use it, but notifications need https, so test those on the laptop.
- Browser notifications only. No phone app yet.
- The slip reader (OCR) is off unless Tesseract is installed. Staff check every slip by eye, which is the plan anyway.

## Windows setup (once)

1. **PostGIS:** install it on PostgreSQL 18 with Stack Builder (Spatial Extensions → PostGIS 3.7). If asked, don't overwrite PostgreSQL's own DLLs.
2. **Database:** `.\scripts\db.ps1 init` creates a small server in the project folder on port 5433.
3. `run.cmd` does the rest on its first run: the Python environment, `backend\.env`, and npm packages.
