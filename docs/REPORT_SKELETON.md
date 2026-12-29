# BloodRide BD - Course Project Report Skeleton (CSE 4508)

*Phase 1 deliverable (`S7-4`). Every numbered section below maps to the course brief, with live evidence and screenshots already on disk.*

---

## 1. Problem Statement & Motivation
- **Context:** Emergency blood sourcing in Dhaka relies on unverified social media posts, phone-number leaks, donor harassment, and donor transport friction.
- **Core Promise:** *"A donor's only job is to give blood. Everything else is our job."*
- **Scope:** Hospital-approved requests, verified trust circles (communities), masked contact, privacy-preserving health gating, two-way escorted rides, blood bank counter handover, and ops oversight.

## 2. System Architecture & Tech Stack
- **Database:** PostgreSQL 16 + PostGIS 3.4 (`postgis/postgis:16-3.4`; `bloodride/db/schema.sql`, `triggers.sql`, `routines.sql`, `views.sql`, `roles.sql`, and numbered migrations `0001`-`0018`).
- **Backend:** FastAPI + `psycopg 3` (`bloodride/backend/app/`), async PostgreSQL `LISTEN/NOTIFY` -> Server-Sent Events (SSE), 60-second advisory-locked escalation worker (`app/escalation.py`), Tesseract 5.5.0 OCR slip check, VAPID Web Push, and FCM.
- **Frontend:** Next.js 16 App Router (`bloodride/frontend/app/`), MapLibre GL + OpenFreeMap (with Esri fallback), bilingual `বাংলা / EN`, installable PWA for donors, dedicated consoles for families (`/request`, `/track`), hospital staff (`/staff`), riders (`/rider`), circle leaders (`/leader`), ops (`/ops`), and BloodRide admin (`/admin`).
- **Mobile & Deploy:** Native Android Kotlin + Jetpack Compose (`bloodride/mobile/`), building both Donor and Rider apps from one codebase; single-origin Caddy 2 + Docker Compose production stack (`bloodride/Caddyfile`, `bloodride/docker-compose.prod.yml`).

## 3. Database Design & Schema
- **ER Diagram:** See `course/DBMS/Team15_ERD.pdf` and `course/DBMS/er_v2_full.png`.
- **Core Entities (20+ tables):** `app_user`, `community`, `community_member`, `community_invite`, `referral`, `donor`, `health_question`, `health_verdict`, `rider`, `hospital`, `hospital_staff`, `requisition_slip`, `blood_request`, `donor_alert`, `message`, `relay_call`, `misuse_report`, `fare_rate`, `mission`, `mission_event`, `trip`, `payout_entry`, `donation`, `check_in`, `ops_contact`.
- **Database-Enforced Invariants (Triggers & Procedures):**
  - `trg_require_approved_slip`: blocks `donor_alert` inserts before staff slip verification (`BR002`).
  - `trg_set_next_eligible` & `trg_check_donor_eligibility`: enforces 90-day medical rest (`BR001`).
  - `accept_request`: row-level lock (`FOR UPDATE`) prevents double-filling; enforces health verdict gate (`BR020`).
  - `donor_cancel_mission` (`0005`): automatically promotes the earliest eligible backup donor or reopens search.
  - `expire_stale_requests` (`0006`) & `sweep_stale_missions` (`0007`): lifecycle hygiene for unfilled requests and abandoned counter missions.
  - `unlock_return`: enforces 20-minute post-donation rest before return ride (`BR030`).
  - `payout_entry` append-only trigger: refuses `UPDATE` and `DELETE`.
  - `clear_arrival_code_on_close` (`0004`): clears single-use counter arrival codes on mission close.
  - `0008`-`0018` invariants: fresh donor location (`0008`), automated slip check metadata (`0011`), pickup consent (`0012`), DGH Demo stock (`0014`), trust/payouts/deferrals (`0015`), pilot hardening (`0016`), web push & escalation state (`0017`), and production audit fixes (`0018`).

## 4. Security & Privilege Separation (RBAC + RLS)
- Four database roles defined in `bloodride/db/roles.sql`: `bloodride_donor`, `bloodride_rider`, `bloodride_staff`, `bloodride_ops`.
- Row-Level Security policies isolate donor rows, rider trips, and health verdicts (verified in `test_phase1.py`).
- **Zero-Leak Health Model:** `health_verdict` stores only `can_donate` / `wait` / `cannot` and `valid_until`; questionnaire answers are discarded immediately.
- **Zero-Leak Phone Numbers:** Phone numbers are stripped from family tracking payloads and enforced by `scripts/contract_check.sh`.

## 5. Analytical Queries & Index Evidence
- **Five Analytical Views (`bloodride/db/views.sql`):**
  1. `v_report_approval_wait` - median & slowest hospital approval times (`percentile_cont`).
  2. `v_report_unfilled` - request fill rates per circle.
  3. `v_report_circle_yield` - donor alert-to-acceptance conversion per circle.
  4. `v_report_referral_tree` - recursive CTE (`WITH RECURSIVE`) measuring invite chain depth and downstream donations.
  5. `v_report_rider_fares` - completed trips, open trips, and fares owed per rider.
- **Spatial & Composite Index Evidence:** See `docs/evidence/index-before-after.txt` (measured on 53,002 donors and 20,300 requests inside a rolled-back transaction: PostGIS GiST index `donor_home_gix` cuts 5 km nearest-donor search from **407.7 ms** sequential scan to **32.5 ms** bitmap index scan - a **12.5x** speedup).

## 6. End-to-End Walkthrough & Visual Evidence
- **Slice 1 (Circles & Request):** `docs/evidence/slice1-request-form.png`, `docs/evidence/slice1-request-form-circle.png`, `docs/evidence/slice1-leader-console.png`
- **Slice 2 (Family Board & Masked Contact):** `docs/evidence/slice2-family-board.png`, `docs/evidence/slice-2-5-track-page.png`
- **Slice 4 (Rider Console & Live Map):** `docs/evidence/slice4-rider-console.png`, `docs/evidence/slice4-family-map.png`, `docs/evidence/map-route.png`
- **Slice 5 (Counter & Certificate):** `docs/evidence/slice5-staff-counter.png`, `docs/evidence/slice5-certificate.png`, `docs/evidence/walk-certificate.png`
- **Slice 6 (Donor Surface & Android Apps):** `docs/evidence/app-donor-home.png`, `docs/evidence/app-donor-alert.png`, `docs/evidence/app-donor-journey.png`, `docs/evidence/app-rider-trip.png`
- **Slice 7 (Ops Desk & Reports):** `docs/evidence/slice7-ops-desk.png`

## 7. Testing, Verification & Engineering Decisions
- **Automated Test Suite:** `bash bloodride/scripts/test.sh` rebuilds a clean `bloodride_test` database from `db/build.sh` + migrations and runs the full `pytest` suite (concurrency race locks, RLS, health gate, rest timer, backup promotion, expiry, counter sweep, escalation, and audit fixes).
- **Contract, Web & Migration Checks:** `scripts/contract_check.sh`, `scripts/web_check.sh`, `scripts/realtime_check.py`, `scripts/phase1_flow.sh`, and `scripts/check_migrations.py`.
- **Key Architectural Decisions & Refusals:** Summarized from `docs/DECISIONS.md` (no phone reveal, no surge/bidding/ratings, no auto-approval, no disease storage).
