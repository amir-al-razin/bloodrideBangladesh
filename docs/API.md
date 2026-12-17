# API

Generated from the running API by `bloodride/scripts/api_doc.py`. Do not edit by hand.

Every route lives under `/api` and answers JSON. Sign-in is a cookie (`br_session`); the family
pages need no account and use a private tracking link instead.

Routes in the **Development only** section are mounted by `app/main.py` only when `ENVIRONMENT`
is not `production`, and answer 404 in a pilot or any other deployment.

## Family (no account)

| Route | What it does |
|---|---|
| `GET` `/api/communities` | The circles a donor can belong to, and a family can aim a request at. |
| `GET` `/api/hospitals` | The hospitals a family can choose from, for the QR poster and the form. |
| `GET` `/api/hospitals/{hospital_id}` | One hospital, by id. |
| `GET` `/api/hospitals/{hospital_id}/donors` | Eligible, available donors per blood group within the first-round radius of a hospital. |
| `POST` `/api/requests` | A family sends a request with a photo of the doctor's slip. No account needed. |

## Hospital staff

| Route | What it does |
|---|---|
| `GET` `/api/staff/counter` | Every donor on the way, at the counter, or resting at this hospital. |
| `POST` `/api/staff/counter/sweep` | Close stale missions left at the counter past stale_hours (default 6). |
| `POST` `/api/staff/expire-stale` | Expire unfilled requests whose needed_by time has passed (scoped to caller's hospital). |
| `POST` `/api/staff/missions/{mission_id}/arrival` | The counter types the code on the donor's phone. That is the only way a mission becomes at_hospital. |
| `POST` `/api/staff/missions/{mission_id}/outcome` | Donated, not today, or cannot accept. No reason is ever typed. |
| `GET` `/api/staff/queue` | Slips waiting for a decision at this hospital, oldest first and overdue on top. |
| `GET` `/api/staff/recent` | Decisions from the last 48 hours, with how the search is going. |
| `POST` `/api/staff/requests/{request_id}/approve` | Approve the slip. Round 0 goes to the family's circle, then the first distance round. |
| `POST` `/api/staff/requests/{request_id}/cancel` | Cancel an open/searching/filled request for this hospital. |
| `POST` `/api/staff/requests/{request_id}/fulfill-stock` | Fulfil a blood request directly from blood bank stock and optionally spawn a replacement search. |
| `POST` `/api/staff/requests/{request_id}/reject` | Reject the slip. No donor is ever alerted for it. |
| `GET` `/api/staff/requests/{request_id}/slip` | The slip photo itself, behind the staff session. |
| `GET` `/api/staff/stock` | Blood bank inventory for this hospital (or all/selected for admin). |
| `POST` `/api/staff/stock` | Set available units for a component and blood group at this hospital. |

## Donor

| Route | What it does |
|---|---|
| `GET` `/api/alerts/{request_id}` | One alert, with the journey so far, the arrival code, and the rider's last position. |
| `POST` `/api/alerts/{request_id}/accept` | I can donate. The first donor wins under a row lock; the health gate can refuse it. |
| `POST` `/api/alerts/{request_id}/call-me` | One press, and the ops desk has a number and a task. No number is ever sent to the app. |
| `POST` `/api/alerts/{request_id}/cancel` | I cannot come anymore. Cancels the mission and promotes the next eligible backup donor. |
| `POST` `/api/alerts/{request_id}/decline` | Not this time. No reason is asked for. |
| `GET` `/api/alerts/{request_id}/health` | Why a donor may not be allowed to accept, in words, before they try. |
| `GET` `/api/alerts/{request_id}/messages` | The masked thread with the family. No number is ever in it. |
| `POST` `/api/alerts/{request_id}/messages` | A short masked message to the family. No number either way. |
| `POST` `/api/alerts/{request_id}/report` | Report the family. Two independent reports block the account; one is only recorded. |
| `POST` `/api/alerts/{request_id}/seen` | The donor opened the alert. |
| `POST` `/api/alerts/{request_id}/share-location` | Donor consents to share their pickup pin with the assigned rider (auto-hidden after pickup). |
| `GET` `/api/me/alerts` | The donor's inbox, newest first. Works without push or Telegram. |
| `GET` `/api/me/certificates` | Every donation through BloodRide, newest first. |
| `GET` `/api/me/certificates/{donation_id}` | One certificate, with the hospital and the date. |
| `POST` `/api/me/check-in/{donation_id}` | How the donor felt the next day. Only 'unwell' reaches a human. |
| `POST` `/api/me/current-location` | Fresh location asked when the site opens: rounded to ~200 m in DB and valid for 6 hours. |
| `POST` `/api/me/donations` | Report Donation |
| `POST` `/api/me/health` | The questionnaire. The answers arrive, the verdict is computed in the database, and only the |
| `GET` `/api/me/history` | Donations and the next eligible date. |
| `POST` `/api/me/location` | Move the home-area pin (used for the distance search). |
| `GET` `/api/me/profile` | Everything the donor's page shows: group, circle, verdict, limits, counts. |
| `POST` `/api/me/settings` | Update Settings |
| `GET` `/api/me/telegram` | Telegram Link |
| `POST` `/api/me/webpush` | Donors get alerts here; staff get 'new request to approve' here. |

## Rider

| Route | What it does |
|---|---|
| `GET` `/api/rider/me` | Me |
| `POST` `/api/rider/me/location` | The phone reports its position while a trip is open. Off a trip, the call is refused, so a |
| `POST` `/api/rider/me/on-duty` | Go On Duty |
| `GET` `/api/rider/ops-contact` | The number a rider is told to ring ("contact BloodRide ops") - until now no screen had one |
| `GET` `/api/rider/payouts` | Split-leg immutable payout entries (Leg 1 at arrival, Leg 2 at drop-off) for this rider. |
| `GET` `/api/rider/trips` | My active trip, plus the missions waiting for a rider near me, sorted nearest donor first. |
| `GET` `/api/rider/trips/{mission_id}` | After accepting: the pickup area, the donor's first name only, the fare, and the donor's |
| `POST` `/api/rider/trips/{mission_id}/accept` | Accept |
| `POST` `/api/rider/trips/{mission_id}/checklist` | Before anyone gets on the bike: spare helmet, charged phone. Ticked, logged, visible to ops. |
| `POST` `/api/rider/trips/{mission_id}/drop-off` | The last four digits, and the trip is closed for good (writes immutable Leg 2 payout). |
| `GET` `/api/rider/trips/{mission_id}/events` | Live status stream for an active trip using the shared LiveBoardBroadcaster. |
| `POST` `/api/rider/trips/{mission_id}/pickup` | The donor reads four digits out loud. The trip stays en_route: getting on the bike is not arriving. |
| `POST` `/api/rider/trips/{mission_id}/return` | The way home, after the rest. The database counts the minutes and refuses early. |

## BloodRide team

| Route | What it does |
|---|---|
| `POST` `/api/admin/block` | Block |
| `GET` `/api/admin/blocked` | Blocked |
| `GET` `/api/admin/hospitals` | Hospitals |
| `POST` `/api/admin/hospitals` | Add Hospital |
| `GET` `/api/admin/overview` | Counts for the top of the page and every request from the last 48 hours, stuck ones first. |
| `POST` `/api/admin/staff` | Add Staff |
| `POST` `/api/admin/staff/{user_id}/remove` | Remove Staff |
| `GET` `/api/ops/attention` | Attention |
| `POST` `/api/ops/attention/{kind}/{target_id}/ack` | Acknowledge/close an ops attention item with an audit note. |
| `GET` `/api/ops/calls` | People who pressed 'call me'. This is the one place the two phone numbers sit together, |
| `POST` `/api/ops/calls/{relay_id}/done` | Call Done |
| `GET` `/api/ops/cohorts` | Thalassemia recurring transfusion cohorts and their paired staggered donors. |
| `POST` `/api/ops/cohorts` | Create a thalassemia cohort (with up to 4 paired donors), or trigger scheduling for one. |
| `POST` `/api/ops/cohorts/{cohort_id}/schedule` | Trigger the next scheduled transfusion request for a thalassemia cohort. |
| `GET` `/api/ops/contacts` | The numbers to ring when a blood bank is late or a rider is stuck. |
| `POST` `/api/ops/contacts` | Add an on-call phone number to the ops desk list. |
| `DELETE` `/api/ops/contacts/{contact_id}` | Remove an on-call phone number from the ops desk list. |
| `POST` `/api/ops/escalation-tick` | Run the escalation worker now. Same idempotent tick as the 60-second loop, for an operator |
| `GET` `/api/ops/funds` | Campus blood club charity funds and recent ledger entries. |
| `POST` `/api/ops/funds/{fund_id}/contribute` | Record a contribution into a campus blood club charity fund. |
| `GET` `/api/ops/live` | Every mission in flight, across all hospitals, with hospital and live rider coordinates. |
| `POST` `/api/ops/missions/{mission_id}/car` | No rider took it in five minutes. The team books and pays for a car instead. |
| `POST` `/api/ops/missions/{mission_id}/sponsor` | Cover a mission's rider fare from a campus charity fund. |
| `POST` `/api/ops/missions/{mission_id}/unlock-code` | Clear a 5-attempt PIN lockout after ops has spoken with the donor and rider. |
| `POST` `/api/ops/missions/{mission_id}/voucher` | Approve a CNG/car self-reimbursement voucher capped at round-trip quote_fare. |
| `POST` `/api/ops/numbers/{user_id}/block` | Block |
| `POST` `/api/ops/numbers/{user_id}/unblock` | A block from two reports can be wrong. The team can lift it, and the reports stay on record. |
| `GET` `/api/ops/reports` | The five analytical queries. Each is a view, so the number can be read and argued with. |
| `POST` `/api/ops/requests/{request_id}/sponsor-fare` | Sponsor a request's active mission fare from a charity fund when the family asked for fare help. |
| `POST` `/api/ops/requests/{request_id}/verify` | Ops duty officer approves or rejects an overdue/escalated slip (records verifier_role = 'ops_duty'). |
| `GET` `/api/ops/tele-recruit` | Unfilled searching requests needing human tele-recruitment, with nearby eligible donor phone numbers. |

## Circle leader

| Route | What it does |
|---|---|
| `GET` `/api/leader/circle` | Circle |
| `GET` `/api/leader/circles` | The BloodRide team can look at any circle. A leader only ever sees their own. |
| `POST` `/api/leader/invites` | Create a cryptographic BR-XXXXXXXX invite code for the leader's circle. |
| `DELETE` `/api/leader/invites/{code}` | Revoke an invite code belonging to the leader's circle. |
| `DELETE` `/api/leader/members/{user_id}` | Remove Member |

## Family tracking (private link)

| Route | What it does |
|---|---|
| `GET` `/api/track/{token}` | Track |
| `POST` `/api/track/{token}/call-me` | The family presses once; the ops desk gets both numbers and a task. |
| `GET` `/api/track/{token}/events` | Track Events |
| `GET` `/api/track/{token}/messages` | The masked thread for this request: what was said, never whose number it is. |
| `POST` `/api/track/{token}/messages` | The family writes to the donor. Nothing here can reveal either side's number. |
| `POST` `/api/track/{token}/pay` | Family initiates payment for a mission's rider fare (bKash / Card / Nagad / Campus Charity Fund). |
| `POST` `/api/track/{token}/report` | The family reports the donor who took their request. Two independent families reporting the |
| `POST` `/api/track/{token}/request-fare-help` | Family asks the BloodRide team / campus fund to help cover the rider fare. |

## Accounts

| Route | What it does |
|---|---|
| `POST` `/api/auth/change-password` | Set a real password. The current one is required, the shared demo ones are refused. |
| `POST` `/api/auth/login` | Login |
| `POST` `/api/auth/logout` | Logout |
| `GET` `/api/auth/me` | Me |
| `POST` `/api/auth/otp/request` | Send a 6-digit code. The code lives for 5 minutes, and a second request inside 60 seconds is |
| `POST` `/api/auth/otp/verify` | Check a code. A verified login code opens the same 30-day session a password would. |
| `POST` `/api/auth/signup` | Signup |

## Development only (404 in production)

The demo tools. `app/main.py` mounts this router only when `ENVIRONMENT` is not
`production`, so every one of these answers **404** in a pilot deployment. They exist so a
demo can fast-forward a rest timer or impersonate a role without touching the database.

| Route | What it does |
|---|---|
| `POST` `/api/dev/escalation-tick` | Run the 60-second worker now, for a demo that cannot wait. Same lock and same database |
| `POST` `/api/dev/fast-forward-rest` | Wind the 20-minute rest back, on the column the BR030 check actually reads. |
| `POST` `/api/dev/impersonate` | Sign in as somebody real, or sign out. One browser, every role, no password typing. |
| `GET` `/api/dev/sample-slip` | The UMCH requisition slip photo, for one click on /request in development. |
| `GET` `/api/dev/state` | Who is signed in, which database is wired, and the one-click personas it contains. |
| `POST` `/api/dev/teleport-rider` | Put the rider's phone where the geofence needs it, through the real location procedure. |
| `POST` `/api/dev/test-webpush` | Send one notification to the signed-in persona (or to any browser-registered donor). This |
| `POST` `/api/devices/push-token` | Register or refresh this device. Upsert on the token, so a reinstall is one row. |
| `GET` `/api/devices/push-token` | List Registered |
| `DELETE` `/api/devices/push-token` | Sign-out: stop sending to this device. The token is accepted in the query string or body. |

## Everything else

| Route | What it does |
|---|---|
| `GET` `/api/health` | Backward compatible: ok, postgis, donors, ocr, telegram and the provider names stay. The new |
| `GET` `/api/health/questions` | The questionnaire itself. The questions live in a table, so a blood bank's form can be |
| `POST` `/api/payments/ipn` | Unified payment confirmation webhook used by sandbox checkout and live SSLCommerz/bKash IPN. |
| `POST` `/api/payments/webhook` | Unified payment confirmation webhook used by sandbox checkout and live SSLCommerz/bKash IPN. |
| `GET` `/api/public-config` | What a client needs before it has a session: the address an SMS link should open. |
| `GET` `/api/push/public-key` | Kept for clients built before the endpoint was renamed. |
| `GET` `/api/push/status` | How many browsers this account currently has alerts switched on for. |
| `POST` `/api/push/subscribe` | Store this browser's subscription. The endpoint is the unique token. |
| `DELETE` `/api/push/subscribe` | Turn browser alerts off. The endpoint is accepted in the query string or the body. |
| `GET` `/api/push/vapid-public-key` | What pushManager.subscribe needs. No session required: the key is public by design. |
