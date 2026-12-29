# BloodRide pilot runbook: one hospital, one donor, one rider

This is the shortest honest path from a clean machine to a working end-to-end BloodRide pilot.
It seeds exactly what the name says: **1 hospital (Demo General Hospital), 1 verified
donor, 1 vetted rider.** No 3,000-row demo database, no fake history.

The demo database (`seed.sql`) is untouched: `bloodride demo`, `preflight.sh` and the course
walkthrough keep working. The pilot lives in its own database, `bloodride_pilot`.

---

## 1. What gets seeded

| Row | Value |
| --- | --- |
| Hospital | Demo General Hospital, Dhaka (sample data) (23.7979, 90.4470) |
| Doctors | Dr. Fictional Paediatrician One (Emp. ID 9001), Dr. Fictional Paediatrician Two (Emp. ID 9002) |
| Blood bank stock | O+ whole blood, RCC, platelet apheresis, FFP, and the small groups |
| Circle | Demo City Pilot Circle, family code `FAMILY-DGH`, member code `JOIN-DGH` |
| Staff | `01500000004` - approves slips, runs the blood bank counter |
| Donor | `01711111111` - O+, phone verified, 400 m from DGH Demo, health verdict clean, eligible today |
| Rider | `01911111111` - on duty, vetted, GPS fix 500 m from DGH Demo |
| Leader | `01750000004` - the circle leader |
| Ops | `01700000000` - overdue approvals, relay calls, payouts |
| Password | `pilot-bloodride-2026` for all five accounts (override with `PILOT_PASSWORD`) |

Change every phone number and the password before a real pilot. Nothing is hard-coded: every value
is an environment variable read by `scripts/seed_pilot.sh`.

---

## 2. Local run (two terminals, hot reload)

```bash
# terminal 1 - build the pilot database and print the credentials
bash bloodride/scripts/seed_pilot.sh

# terminal 2 - the API against the pilot database (not run.sh: it rebuilds the demo database)
cd bloodride/backend
DATABASE_URL=postgresql://postgres@localhost:5433/bloodride_pilot .venv/bin/python run.py --reload

# terminal 3 - the website
cd bloodride/frontend && npm run dev
```

Then open <http://localhost:3000>.

The database port is whatever `backend/.env` says (5433 for `run.sh`, 5434 for the compose demo).
`scripts/db_env.sh` resolves it, so `seed_pilot.sh` and the API always agree.

### Custom accounts

```bash
PILOT_PASSWORD='a-real-password-2026' \
PILOT_DONOR_PHONE=01712345678 \
PILOT_RIDER_PHONE=01987654321 \
PILOT_STAFF_PHONE=01511111111 \
PILOT_MUST_CHANGE=true \
bash bloodride/scripts/seed_pilot.sh
```

`PILOT_MUST_CHANGE=true` sets `app_user.must_change_password` for the five accounts, so the app can
ask them to choose their own password on first sign-in. Leave it false for a demo.

### Verify without changing anything

```bash
bash bloodride/scripts/seed_pilot.sh --check
```

It asserts the exact counts (1 hospital, 1 donor, 1 rider, 1 staff, 1 ops) **and** runs one real
request through the database - submit, approve, alert round, donor accepts, rider takes the trip -
inside a transaction that is rolled back. The pilot database still has zero requests afterwards.
If that flow does not work, the script exits non-zero.

---

## 3. The ten-minute walkthrough

1. **Family sends a slip** - open `/request`. Choose Demo General Hospital. The slip
   photo must be a real JPEG/PNG/WebP under 5 MB (a renamed executable is refused with 400, an
   oversized file with 413). Use the code `FAMILY-DGH` as the family code so the circle round is
   allowed.
2. **Staff approves** - sign in as `01500000004`. The slip is in the queue (OCR reads the Emp. ID,
   date, blood group and component when Tesseract is installed). Press approve. **This is the only
   action that alerts a donor.**
3. **The one donor is alerted** - sign in as `01711111111` (`/donor`). The alert names the hospital
   and the distance. Accept it. Because the donor wants the ride, a mission is reserved.
4. **The one rider takes the trip** - sign in as `01911111111` (`/rider`). Take the trip. The
   pickup code is shown on the donor's page and typed by the rider; the same for the drop-off.
5. **Blood bank counter** - back on `/staff`, type the arrival code the donor shows. Press
   Donated / Not today / Cannot accept. **No disease name is ever stored, only the verdict.**
6. **Rest and ride home** - the ride home unlocks 20 minutes after the bag is taken.
7. **Family tracking page** - the link from step 1 (`/track/<token>`) shows the status live. It
   never shows a donor's phone number.
8. **Ops desk** - sign in as `01700000000` (`/ops`): overdue approvals, relay calls ("please call
   me"), rider payouts, ride vouchers.

If a step does nothing, check `/api/health` first (see below) and then the API log.

---

## 4. Docker + Caddy + Tesseract (the production stack)

```bash
cp bloodride/.env.example bloodride/.env.prod
# edit: POSTGRES_PASSWORD, SESSION_SECRET (32+ chars), LINK_SECRET, SITE_ADDRESS, PUBLIC_BASE_URL, COOKIE_SECURE
bash bloodride/scripts/pilot_up.sh --docker
```

What this brings up (`bloodride/docker-compose.prod.yml`):

| Service | What it is |
| --- | --- |
| `db` | `postgis/postgis:16-3.4`, password auth (`scram-sha-256`), named volume, health check |
| `api` | `bloodride/backend/Dockerfile`: python 3.12 + **Tesseract (eng + ben)** + psql, non-root uid 10001, health check on `/api/health` |
| `web` | `bloodride/frontend/Dockerfile`: Node 20 Alpine multi-stage build, non-root, health check on `:3000` |
| `proxy` | `caddy:2-alpine` with `bloodride/Caddyfile`: TLS, one origin, `flush_interval -1` on the two SSE streams, `request_body { max_size 6MB }` |

`SITE_ADDRESS=:80` serves plain HTTP for a laptop or a bare IP; keep `COOKIE_SECURE=false` there (otherwise browsers silently drop `Secure` session cookies over HTTP and sign-in fails). Set it to a real domain (`SITE_ADDRESS=bloodride.example.org`), point the DNS A record at the machine and open 80/443, and Caddy obtains and renews the certificate itself. Set `PUBLIC_BASE_URL` to the same https address and `COOKIE_SECURE=true` so the session cookie is Secure-only.

**The API refuses to start in production** (and says why in the log) when:

- `SESSION_SECRET` or `LINK_SECRET` is missing, shorter than 32 characters, or a known default;
- `SMS_DEBUG_RETURN_OTP=true` (that would put a login code in an API response);
- `DATABASE_URL` connects as `postgres` with no password.

That check is `config.production_config_problems()` and it is covered by a test.

Other things the production stack does on purpose:

- the database and the API publish no ports: only the proxy is reachable;
- the API applies security headers (`nosniff`, `DENY` framing, referrer policy, permissions policy)
  to every response, including errors and 429s;
- CORS is `CORS_ORIGINS` (defaults to `PUBLIC_URL`), and `X-Forwarded-For` is only trusted because
  Caddy sets it (`TRUST_PROXY_HEADERS=true`).

Stop it with `docker compose --env-file bloodride/.env.prod -f bloodride/docker-compose.prod.yml down`
(add `-v` only when you mean to delete the database).

---

## 5. Plugging in real services

Everything below is off by default, so the pilot runs with no accounts anywhere. Each one is a
one-line environment change and a restart.

### SMS / OTP

`SMS_PROVIDER=sandbox` (default) sends nothing. In development the API returns the code as
`dev_otp` so the flow is testable. **In production it never does**, and the API refuses to boot if
someone tries to force it on.

**SSL Wireless** (Bangladesh):

```dotenv
SMS_PROVIDER=ssl_wireless
SSLWIRELESS_API_TOKEN=...     # dashboard API token
SSLWIRELESS_SID=...           # approved sender ID / mask
```

**BulkSMSBD** (Bangladesh):

```dotenv
SMS_PROVIDER=bulksmsbd
BULKSMSBD_API_KEY=...
BULKSMSBD_SENDER_ID=...
```

Rules that do not change with the provider: 6-digit code from `secrets`, only its SHA-256 hash is
stored, 5-minute life, 60-second resend cooldown, 5 attempts then lockout. Phone verification and
OTP login are at `/api/auth/otp/request` and `/api/auth/otp/verify`; changing a password is
`/api/auth/change-password` and refuses the shared demo passwords.

### Push notifications (FCM + Web Push)

`PUSH_PROVIDER=sandbox` records a structured log line and sends nothing. For real delivery:

```dotenv
PUSH_PROVIDER=fcm
FCM_PROJECT_ID=your-firebase-project
FCM_SERVICE_ACCOUNT_JSON=/run/secrets/firebase-service-account.json   # path inside the API container
```

Mount the service account JSON read-only into the `api` service; never commit it
(`firebase-service-account*.json` is in `.gitignore`). The Android app's `google-services.json`
belongs in `mobile/app/` on the build machine only.

The app registers its token at `POST /api/devices/push-token` (`platform` = android/ios/web,
`app_flavor` = donor/rider/staff/ops), lists it with `GET`, and deactivates it on sign-out with
`DELETE`. A push is always best-effort: a failed send is logged, never raised, so a request cannot
fail because Google was slow.

### Payments

`PAYMENT_PROVIDER=sandbox` simulates the gateway. The webhook is
`POST /api/payments/webhook` and accepts the SSLCommerz (`tran_id`/`val_id`) and bKash shape as well
as the sandbox one. For live:

```dotenv
PAYMENT_PROVIDER=sslcommerz
SSLCOMMERZ_STORE_ID=...
SSLCOMMERZ_STORE_PASSWD=...
SSLCOMMERZ_LIVE=1
```

`PAYMENT_PROVIDER=bkash` is a placeholder only: checkout/execute is not implemented and production refuses it. Use sslcommerz or sandbox.

**No money ever goes to a donor.** The family pays the ride; the rider is paid for the ride.

---

## 6. Rate limits (and why a normal run never sees a 429)

| Endpoint | Limit |
| --- | --- |
| `POST /api/auth/login` | 15 / 60 s per IP + phone |
| `POST /api/auth/otp/request` | 5 / 300 s per phone, 15 / 300 s per IP |
| `POST /api/requests` | 10 / 600 s per IP |
| PIN entry (`pickup`, `drop-off`, counter `arrival`) | 20 / 60 s per IP, plus the database 5-attempt lockout |

Everything is tunable with `RATE_LIMIT_*` variables, and `RATE_LIMIT_ENABLED=false` turns the
in-memory limiter off entirely (use it only if an upstream proxy already limits). A 429 always
carries `Retry-After` and a JSON body with `error: "rate_limited"`.

The test suite resets the windows between tests, so a full `scripts/test.sh` run never trips them
by accident; the tests that assert 429 do it deliberately.

---

## 7. Health, logs, and the usual traps

```bash
curl -s http://localhost/api/health | python3 -m json.tool
```

Expected keys: `ok`, `postgis`, `donors`, `ocr`, `telegram`, `sms_provider`, `push_provider`,
`environment`. `ocr: true` means Tesseract is installed (always true in the production image).

- **The OCR is off?** `tesseract --version` inside the API container. The production image installs
  `tesseract-ocr-eng` and `tesseract-ocr-ben`; the local machine may not have it, and then every
  slip goes to staff review by eye. That is a fallback, not a failure.
- **A database built before a migration is a database of lies.** After changing `db/`, rebuild:
  `bash bloodride/scripts/reset.sh` (demo) or `bash bloodride/scripts/seed_pilot.sh` (pilot).
- **The host date is not the database date.** Dhaka is UTC+6; tests ask the database for today.
- **The slip is refused as reused?** `requisition_slip.image_hash` is unique: the same photo cannot
  create two requests.
- **Only one rider on duty** means only one trip at a time. That is the point of the pilot: the
  constraint is visible, not hidden behind 3,000 rows.

---

## 8. What this pilot does NOT do

- It does not prove a hospital integration: approvals are still a person pressing a button.
- It does not replace the ops phone: a family still gets a human relay, never a donor's number.
- It does not scale: one API container holds the rate-limit windows in memory.
- It does not pay donors, ever.

---

## 9. Local single-browser manual walkthrough (dev sandbox)

Testing all five roles on one laptop (or showing the pilot to a hospital on one phone) used to mean
five sign-ins, editing GPS coordinates by hand, and waiting twenty minutes for the rest timer. The
**dev sandbox** removes that friction. It exists only outside production.

### Start the stack

```bash
# demo database: 3,042 donors, 4 hospitals, sample history
# (note: `bash start.sh` alone prints status; pass `demo` to start the containers)
bash start.sh demo

# pilot database: 1 hospital (DGH Demo), 1 donor, 1 rider
bash bloodride/scripts/seed_pilot.sh
cd bloodride/backend
DATABASE_URL=postgresql://postgres@localhost:5433/bloodride_pilot .venv/bin/python run.py --reload
cd bloodride/frontend && npm run dev
```

Open <http://localhost:3000>. A dark **Sandbox** pill sits in the bottom-right corner. It reads the
database it is pointed at and says which one: `demo db · 3,042 donors` or `pilot db · 1 donors`.

### What the pill does

| Control | What happens |
| --- | --- |
| **Switch role** | Signs the same browser in as a real account from the current database: Family / guest, Hospital Staff (DGH Demo when the latest request is at DGH Demo), Matched Donor, Escort Rider, Ops Desk, Circle Leader. One click, no password, no second browser. |
| **Family / guest** | Signs out and opens the active request's `/track/{token}`, or `/request` when nothing is running. |
| **GPS -> Donor Pickup / Midway / Hospital Gate** | Moves the signed-in trip's rider GPS to the exact geofenced point (BR046), through the same procedure the phone calls, so `/track/{token}` and `/rider` update live over the existing SSE stream. |
| **Skip 20m Rest Timer** | Winds the post-donation rest (BR030) back by 21 minutes on `mission.donated_at`, so the ride home unlocks at once. |
| **Mission summary** | Request id, status, hospital, blood group, alerted count, trip status, and the pickup / arrival / drop-off codes, so one person can play both sides of every code handover. |
| **Use sample DGH Demo slip** (on `/request`) | Attaches the DGH Demo requisition photo as if it came from the file picker, so a slip can be sent without hunting for a photo. It only appears when the sandbox is available. |

### The two-minute lifecycle

1. `/request` - choose Demo General Hospital, pick a blood group, **Use sample DGH Demo slip**,
   send. You land on the private tracking link.
2. **Sandbox -> Hospital Staff** - approve the slip. Ten nearby donors are alerted.
3. **Sandbox -> Matched Donor** - open the alert, tick the three checks, choose the escorted bike
   ride, **I can donate**.
4. **Sandbox -> Escort Rider** - take the trip, tick the checklist, **GPS -> Donor Pickup** in the
   pill, type the pickup code shown there.
5. **Sandbox -> Hospital Staff** - At the counter, type the arrival code, press **Donated**.
6. **Sandbox -> Escort Rider** - **Skip 20m Rest Timer**, **Unlock return ride**,
   **GPS -> Donor Pickup**, type the drop-off code. The mission is `completed`.

### Production isolation

The API mounts `/api/dev` only when `ENVIRONMENT` is not `production`, and every route in it checks
again on each call and answers `404 Not Found`. The website renders the pill only when
`GET /api/dev/state` answers `200`; a `404`, an unreachable API, or a managed deployment leaves no
trace of it in the page.
