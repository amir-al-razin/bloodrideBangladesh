# BloodRide tech stack

| Layer | Choice | Why |
|---|---|---|
| Database | **PostgreSQL 16 + PostGIS 3.4** (`postgis/postgis:16-3.4`) | Triggers, procedures, cursors, row locks and LISTEN/NOTIFY for the DBMS lab; PostGIS for "donors within X km, nearest first" |
| Backend | **Python 3 + FastAPI** (uvicorn) | Small, fast to write, async (needed for server-sent events) |
| DB driver | **psycopg 3** (+ psycopg_pool) | Plain SQL, calls our procedures directly; async LISTEN for the live board |
| Frontend | **Next.js 16** (React, TypeScript, MapLibre GL) | Website for families, hospital staff and our team; bilingual `বাংলা / EN` |
| Donor and rider apps | **Native Android**: Kotlin + Jetpack Compose, MapLibre, Firebase Cloud Messaging for alerts | Loud, reliable notifications that work when the app is closed; talks to the same API as the website |
| Live board | **PostgreSQL LISTEN/NOTIFY → server-sent events (SSE)** | A trigger fires on every alert change; the open page updates without refreshing |
| Alerts | **Web push** (pywebpush + VAPID, service worker) and **Telegram Bot API** | Free; web push works on phones over HTTPS or localhost; Telegram works everywhere |
| Approval | Hospital staff sign in and approve each request; trigger `trg_require_approved_slip` blocks alerts until then | A person checks the slip. OCR (Tesseract + `auto_check_slip`) only gives them a hint |
| Sign-in | Phone + password, bcrypt hashes with **pgcrypto**, session cookie | Donors and staff have real accounts; patients never need one |
| QR posters | `qrcode` (npm) | One poster per hospital, opens the request form with the hospital filled in |
| Tests | **pytest** | Includes the race test: two donors accept at the same moment, exactly one wins |
| Version control | **Git + GitHub** | One repository, one folder per layer |
| Rides | Rider search on PostGIS, live MapLibre map (OpenFreeMap + Esri fallback), OSRM for fare by distance | Rides are core (see PROJECT.md). Kafka dropped: LISTEN/NOTIFY is enough at our size |
| Proxy / Deploy | **Caddy 2 + Docker Compose** | Single-origin TLS proxy (`Caddyfile`), `docker-compose.prod.yml` for pilot, `docker-compose.yml` for lab |

## Folder layout

```
bloodride/
├── db/          schema.sql, triggers.sql, routines.sql, views.sql, seed.sql, migrations/, build.sh
├── backend/     FastAPI app (app/), tests/, requirements.txt, .env.example
├── frontend/    Next.js app
└── scripts/     database setup helpers
```
