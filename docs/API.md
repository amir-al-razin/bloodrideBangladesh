# API

Generated from the running API by `bloodride/scripts/api_doc.py`. Do not edit by hand.

Every route lives under `/api` and answers JSON. Sign-in is a cookie (`br_session`); the family
pages need no account and use a private tracking link instead.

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
| `POST` `/api/staff/missions/{mission_id}/arrival` | The counter types the code on the donor's phone. That is the only way a mission becomes at_hospital. |
| `POST` `/api/staff/missions/{mission_id}/outcome` | Donated, not today, or cannot accept. No reason is ever typed. |
| `GET` `/api/staff/queue` | Slips waiting for a decision at this hospital, oldest first and overdue on top. |
| `GET` `/api/staff/recent` | Decisions from the last 48 hours, with how the search is going. |
| `POST` `/api/staff/requests/{request_id}/approve` | Approve the slip. Round 0 goes to the family's circle, then the first distance round. |
| `POST` `/api/staff/requests/{request_id}/reject` | Reject the slip. No donor is ever alerted for it. |
| `GET` `/api/staff/requests/{request_id}/slip` | The slip photo itself, behind the staff session. |

## Donor

| Route | What it does |
|---|---|
| `GET` `/api/alerts/{request_id}` | One alert, with the journey so far, the arrival code, and the rider's last position. |
| `POST` `/api/alerts/{request_id}/accept` | I can donate. The first donor wins under a row lock; the health gate can refuse it. |
| `POST` `/api/alerts/{request_id}/call-me` | One press, and the ops desk has a number and a task. No number is ever sent to the app. |
| `POST` `/api/alerts/{request_id}/decline` | Not this time. No reason is asked for. |
| `GET` `/api/alerts/{request_id}/health` | Why a donor may not be allowed to accept, in words, before they try. |
| `GET` `/api/alerts/{request_id}/messages` | The masked thread with the family. No number is ever in it. |
| `POST` `/api/alerts/{request_id}/messages` | A short masked message to the family. No number either way. |
| `POST` `/api/alerts/{request_id}/report` | Report the family. Two independent reports block the account; one is only recorded. |
| `POST` `/api/alerts/{request_id}/seen` | The donor opened the alert. |
| `GET` `/api/me/alerts` | The donor's inbox, newest first. Works without push or Telegram. |
| `GET` `/api/me/certificates` | Every donation through BloodRide, newest first. |
| `GET` `/api/me/certificates/{donation_id}` | One certificate, with the hospital and the date. |
| `POST` `/api/me/check-in/{donation_id}` | How the donor felt the next day. Only 'unwell' reaches a human. |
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
| `GET` `/api/rider/trips` | My active trip, plus the missions waiting for a rider near me. Before accepting, a candidate |
| `GET` `/api/rider/trips/{mission_id}` | After accepting: the pickup area, the donor's first name only, both codes, the fare. |
| `POST` `/api/rider/trips/{mission_id}/accept` | Accept |
| `POST` `/api/rider/trips/{mission_id}/checklist` | Before anyone gets on the bike: spare helmet, charged phone. Ticked, logged, visible to ops. |
| `POST` `/api/rider/trips/{mission_id}/drop-off` | The last four digits, and the trip is closed for good. |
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
| `GET` `/api/ops/calls` | People who pressed 'call me'. This is the one place the two phone numbers sit together, |
| `POST` `/api/ops/calls/{relay_id}/done` | Call Done |
| `GET` `/api/ops/contacts` | The numbers to ring when a blood bank is late or a rider is stuck. |
| `POST` `/api/ops/contacts` | Add an on-call phone number to the ops desk list. |
| `DELETE` `/api/ops/contacts/{contact_id}` | Remove an on-call phone number from the ops desk list. |
| `GET` `/api/ops/live` | Every mission in flight, across all hospitals. |
| `POST` `/api/ops/missions/{mission_id}/car` | No rider took it in five minutes. The team books and pays for a car instead. |
| `POST` `/api/ops/numbers/{user_id}/block` | Block |
| `POST` `/api/ops/numbers/{user_id}/unblock` | A block from two reports can be wrong. The team can lift it, and the reports stay on record. |
| `GET` `/api/ops/reports` | The five analytical queries. Each is a view, so the number can be read and argued with. |

## Circle leader

| Route | What it does |
|---|---|
| `GET` `/api/leader/circle` | Circle |
| `GET` `/api/leader/circles` | The BloodRide team can look at any circle. A leader only ever sees their own. |
| `DELETE` `/api/leader/members/{user_id}` | Remove Member |

## Family tracking (private link)

| Route | What it does |
|---|---|
| `GET` `/api/track/{token}` | Track |
| `POST` `/api/track/{token}/call-me` | The family presses once; the ops desk gets both numbers and a task. |
| `GET` `/api/track/{token}/events` | Track Events |
| `GET` `/api/track/{token}/messages` | The masked thread for this request: what was said, never who's number it is. |
| `POST` `/api/track/{token}/messages` | The family writes to the donor. Nothing here can reveal either side's number. |
| `POST` `/api/track/{token}/report` | The family reports the donor who took their request. Two independent families reporting the |

## Accounts

| Route | What it does |
|---|---|
| `POST` `/api/auth/login` | Login |
| `POST` `/api/auth/logout` | Logout |
| `GET` `/api/auth/me` | Me |
| `POST` `/api/auth/signup` | Signup |

## Everything else

| Route | What it does |
|---|---|
| `GET` `/api/health` | Health |
| `GET` `/api/health/questions` | The questionnaire itself. The questions live in a table, so a blood bank's form can be |
| `GET` `/api/push/public-key` | Push Public Key |
