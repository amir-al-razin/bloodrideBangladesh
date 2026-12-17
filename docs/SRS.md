# BloodRide BD - One-Page Software Requirements Specification (SRS)

*Phase 1 deliverable (`S7-5`). Everything a stranger needs to predict the system's behavior.*

## 1. Purpose
BloodRide BD coordinates hospital-approved emergency blood donations in Dhaka. **Invariant:** a donor's only job is to give blood; verification, transport, privacy, and follow-up are handled by the system.

## 2. Actors & Roles
| Role | Surface | Capabilities | Explicit Restrictions |
|---|---|---|---|
| **Family** | Web (`/request`, `/track/<token>`) | Submit slip photo, aim at a circle (with invite code), watch live progress & map, send masked messages, request ops call relay, report donor | No account required; never sees any donor phone number or health data |
| **Hospital Staff** | Web (`/staff`) | Approve/reject slips for own hospital, confirm donor arrival via 4-digit code, record outcome (`Donated` / `Not today` / `Cannot accept`), sweep stale counter missions | Cannot approve other hospitals' requests; never types a medical reason |
| **Donor** | Web PWA (`/donor`, `/alert/<id>`) & Android App | Sign up, complete health check, set availability/quiet hours/max km/weekly cap/language, accept/decline/cancel alerts, view codes, download certificate, next-day check-in | Never pays; never sees family phone number; blocked if inside 90-day rest or health verdict != `can_donate` |
| **Rider** | Web (`/rider`) & Android App | Toggle on-duty, accept one open trip, complete safety checklist, verify pickup/drop-off codes, share live GPS during active trip | Sees area/distance only before accept; one active trip max; never sees health data; sees donor phone only while `en_route` before `pickup_at` |
| **Circle Leader** | Web (`/leader`) | View member count & availability, manage circle membership | Never sees health verdicts or wait dates |
| **Ops Team (Admin)** | Web (`/ops`, `/admin`) | Chase overdue approvals, book car fallback, relay calls, manage on-call numbers, unblock accounts, view live map & 5 analytical reports | Never auto-approves slips; cannot edit/delete `payout_entry` rows |

## 3. The Eight-Step Core Workflow
1. **Request:** Family scans hospital QR poster (`/request?hospital=<id>`), uploads doctor's slip photo (deduplicated by image hash), optionally provides a circle family invite code.
2. **Approval:** Hospital staff review the slip and approve or reject. Overdue requests (5 min emergency / 15 min urgent / 60 min scheduled) escalate to ops; never auto-approved. Unfilled requests past `needed_by + grace` expire automatically.
3. **Alerting:** Round 0 alerts verified circle members first; distance rounds widen (5 -> 10 -> 20 -> 35 km) obeying donor eligibility (90-day rest, health verdict, quiet hours except emergency, `max_km`, weekly cap, no active mission).
4. **Acceptance & Backup:** First donor wins under a `FOR UPDATE` row lock; later acceptors join the backup list. If an accepted donor cancels before arrival, the earliest eligible backup is promoted automatically (or search reopens).
5. **Escort:** Fare is quoted from `fare_rate`. First rider wins under a row lock, completes the safety checklist (spare helmet, charged phone), verifies the 4-digit pickup code, and streams live GPS to family/donor/ops. If no rider accepts in 5 min, ops books a car fallback.
6. **Counter Handover:** Staff enter the donor's 4-digit arrival code (`en_route` -> `at_hospital`), then press `Donated`, `Not today`, or `Cannot accept`. Arrival code clears automatically on mission close.
7. **Rest & Return:** `Donated` writes a `donation` row (moving `next_eligible_date` +90 days) and starts a DB-enforced 20-minute rest timer before the return leg unlocks (`BR030`). Drop-off code closes the trip and records append-only rider payout.
8. **After-Care:** Donor receives printable certificate & attendance letter (`/certificate/<id>`) and completes next-day check-in (`fine` or `unwell`; only `unwell` alerts ops).

## 4. Non-Negotiable Rules (Refusals)
- **No phone number disclosure** to families or staff, and never to riders before accept or after pickup (families use masked messaging + ops call relay; assigned vetted riders get a pickup-only call number strictly while `en_route` before `pickup_at`).
- **No disease or health-answer storage** (verdict-only table `health_verdict`).
- **No payment to donors** (blood is free; family/sponsor pays fixed published ride fare).
- **No surge pricing, star ratings, batching, or rider bidding.**
- **No automatic slip approval.**

## 5. Shipped Architecture (Waves 6-11)
- **Escalation Worker:** 60-second idempotent background loop under a PostgreSQL advisory lock (`app/escalation.py`, `main.py`) that widens stalled searches and alerts ops.
- **Web Push & FCM:** VAPID web push (`/api/push/*`, `public/sw.js`) alongside Firebase Cloud Messaging (`/api/devices/push-token`) for Android.
- **Dev Sandbox:** `/api/dev/*` and `dev-sandbox-bar` are gated on `ENVIRONMENT != production` (404 in production).
- **Mapping:** MapLibre GL + OpenFreeMap (`tiles.openfreemap.org/styles/positron`) with an Esri Leaflet fallback.
- **Bilingual UI:** Full `বাংলা / EN` parity across web (`lib/i18n.tsx`) and Android (`Lang.kt`, `Labels.kt`).
- **Production Topology:** Single-origin Caddy 2 proxy (`bloodride/Caddyfile`, `bloodride/docker-compose.prod.yml`) fronting Next.js 16, FastAPI + Tesseract 5.5.0, and PostGIS 16-3.4, plus the two-flavour Android build (`donor` + `rider`).
