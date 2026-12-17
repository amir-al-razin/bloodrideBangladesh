# BloodRide BD - Product Architecture & Invariants

BloodRide BD coordinates hospital-approved blood donations in Dhaka and provides escorted two-way transport so willing donors never drop out due to traffic, fare cost, or coordination confusion.

**Core invariant:** The donor's only job is to give blood. Verification, matching, transport, privacy protection, and post-donation care are handled by the system.

## Non-Negotiable Refusals

1. **Zero phone number leakage to families or staff:** Families and donors communicate only through masked messages (phone-filtered) and a human Ops call relay. An assigned, vetted rider receives a one-tap `Call donor` number strictly during `en_route` pickup before `pickup_at` is confirmed; it disappears automatically from the payload once pickup is confirmed.
2. **Verdict-only health handling:** Health readiness checks store only `can_donate` or deferral state (`health_verdict`). At the hospital counter, staff tap one of three outcome buttons (`Donated`, `Not today`, `Cannot accept`) - no disease name or medical reason is ever typed or stored.
3. **Blood is always free:** Donors are never paid and blood is never sold. Families pay the fixed published ride fare (or a Campus Charity Fund sponsors it). No surge pricing, star ratings, batching, or rider bidding.
4. **Human slip verification:** A doctor's requisition slip is never auto-approved. Hospital blood bank staff, the campus medical unit (United Medical College Hospital pilot), or 24-7 Ops duty verifiers inspect the slip before donor alerts leave the system.
5. **Database-enforced safety rules:** Lifecycle locks, rest periods (90 days male / 120 days female), single active mission/trip constraints, 20-minute post-donation recovery (`BR030`), geofenced donor-held codes, and append-only rider payouts live in PostgreSQL.

## Surfaces & Operating Modes

- **Persuade (`/`):** Introduces the mission and routes visitors cleanly through three doors: Family (`/request`), Donor (`/donor`), and Hospital Staff (`/staff`).
- **Read (`/flow`, `/faq`, `/posters`, `/poster/[hospitalId]`):** Explains the 8-stage end-to-end architecture, safety rules, privacy guarantees, and provides printable A4 hospital QR posters (including United Medical College Hospital).
- **Operate (`/request`, `/track/[token]`, `/staff`, `/donor`, `/alert/[requestId]`, `/rider`, `/ops`, `/leader`, `/admin`, `/certificate/[donationId]`):** Role-specific operational desks built for fast triage and one-handed mobile use.

## Eight-Stage End-to-End Lifecycle

1. **Requisition Intake & Automated Triage:** Family scans the hospital QR poster (`/request?hospital=<id>`), selects blood group and component (`Whole Blood`, `RCC`, `Plt Apheresis`, `FFP`), uploads the doctor's slip photo (SHA-256 + 64-bit `dHash` near-duplicate check, OCR `Emp. ID` / `BMDC` / `UHID`), optionally enters a verified Circle Invite Code (required for Round 0), and sees a zero-PII standby ping.
2. **Human Verification & Shelf-First Check:** Hospital staff, campus medical unit, or 24-7 Ops verifier inspects the slip alongside automated safety flags. Staff can issue matching `Hospital Stock` immediately with a 24-hour replacement search, or start live donor matching.
3. **Tiered Donor Matching:** Proven Round-0 Circle (verified invite code only) runs first, then widening fresh-location rings (`5 km -> 10 km -> 20 km -> 35 km`) respecting rest windows, quiet hours, weekly caps, and active-mission locks. After 5 minutes without acceptance, Ops and Circle Leaders receive a tele-recruitment queue.
4. **Health Readiness, Backup Promotion & Transport Choice:** Donor completes the 4-cause Dhaka deferral check, claims the slot under a row lock (`FOR UPDATE`), and extra volunteers queue as warm backups. Donor chooses self-travel (`<= 3 km`), escorted bike ride, or safe CNG/car voucher.
5. **Escorted Pickup & Donor-Held Code:** Vetted on-duty riders see area and distance only before accepting. After acceptance, the rider completes the helmet and phone checklist, uses pre-pickup `Call donor` if needed, and enters the donor's 4-digit `pickup_code` inside a 250 m GPS geofence (with 5-try lockout). Family or Campus Charity Fund pre-settles the fixed ride fare. If no rider accepts in 5 minutes, Ops books a car fallback.
6. **Counter Handover & Instant Leg-1 Payout:** Staff enter the donor's 4-digit `arrival_code` at the blood bank counter, recording Leg-1 `payout_entry`. After screening and donation, staff tap `Donated`, `Not today`, or `Cannot accept` (permanent DB lock; `arrival_code` clears on close; automatic backup promotion if needed).
7. **DB-Enforced 20-Min Rest & Cloaked Live Tracking:** `Donated` starts a mandatory 20-minute rest timer enforced in PostgreSQL (`BR030`). Family tracking (`/track/<token>`) uses 600 m random-offset route privacy, first-name-only display, phone-filtered masked chat, and Ops call relay.
8. **Return Drop-off, Leg-2 Payout, Certificate & Next-Day Care:** After rest finishes, the return ride unlocks. Entering the donor's 4-digit `dropoff_code` (geofenced) records Leg-2 `payout_entry` and closes the mission. The donor receives a printable A4 Certificate of Donation and Attendance Letter, plus a next-day check-in where only `Unwell` triggers a human Ops callback.
