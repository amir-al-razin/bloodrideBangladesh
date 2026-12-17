# Docker

BloodRide has two Compose stacks: a **lab stack** for local demos and a **pilot/production stack** with Caddy TLS and Tesseract OCR. **Do not use Docker for daily development**: `bash start.sh dev` (wrapping `bloodride/run.sh`) with hot reload is faster, and the Android app is built on the host either way.

## 1. Lab stack (`bloodride/docker-compose.yml`, no TLS, no OCR)

Use this for a quick local demo or when a laptop fights with Python or Node.

```bash
# from anywhere: builds containers, seeds sample data, waits for /api/health
bash start.sh demo
open http://localhost:3000

# or directly from bloodride/:
cd bloodride
MIGRATE_SEED=1 docker compose up --build -d
docker compose logs -f api        # watch the API
docker compose down               # stop (pgdata, uploads, vapid volumes survive)
docker compose down -v            # stop and throw the data away
```

| Service | Image | Port | Notes |
|---|---|---|---|
| `web` | `frontend/Dockerfile` | 3000 | Next.js 16 production build (non-root `node`), `/api` rewritten to `api:8000` |
| `api` | `backend/Dockerfile` (`INSTALL_OCR=0`) | 8000 | Python 3.12, `TZ=Asia/Dhaka`, `MIGRATE_SEED=1`, runs `scripts/migrate.sh` on boot |
| `db` | `postgis/postgis:16-3.4` | **5434** | Postgres 16 + PostGIS 3.4, named volume `pgdata` |

The database is on **5434, not 5433**, on purpose: `run.sh` already owns 5433 on a developer laptop.

## 2. Pilot / production stack (`bloodride/docker-compose.prod.yml` + Caddy + Tesseract)

This is the single-origin hospital deployment (`bloodride/PILOT_RUNBOOK.md` has the full operator checklist).

```bash
cp bloodride/.env.example bloodride/.env.prod
# set POSTGRES_PASSWORD, SESSION_SECRET, LINK_SECRET, SITE_ADDRESS, and COOKIE_SECURE
bash bloodride/scripts/pilot_up.sh --docker
```

| Service | Image | Port | Notes |
|---|---|---|---|
| `caddy` | `caddy:2-alpine` | 80, 443 | `bloodride/Caddyfile`: single-origin proxy, unbuffered SSE (`text/event-stream`), CSP for OpenFreeMap, HSTS on TLS, 6 MB upload cap (paired with `MAX_SLIP_BYTES=5242880`) |
| `web` | `frontend/Dockerfile` | internal | Next.js 16 production build (`API_ORIGIN=http://api:8000`) |
| `api` | `backend/Dockerfile` | internal | Python 3.12 + Tesseract 5.5.0 (`eng` + `ben`), `TZ=Asia/Dhaka`, `MIGRATE_SEED=0`, uid 10001 owns `/app/backend/uploads` and `/app/backend/.vapid` |
| `db` | `postgis/postgis:16-3.4` | internal | `--auth-host=scram-sha-256`, named volume `pgdata` |

- **Lab vs TLS cookies:** `.env.example` defaults `SITE_ADDRESS=:80` with `COOKIE_SECURE=false` so HTTP lab deploys can sign in. For a real HTTPS domain, set `SITE_ADDRESS=bloodride.example.org` and `COOKIE_SECURE=true`.
- **Required secrets:** `docker-compose.prod.yml` refuses to start if `POSTGRES_PASSWORD`, `SESSION_SECRET`, or `LINK_SECRET` is unset.

## Migrations on boot

On start, `api` runs `scripts/migrate.sh`, which builds from the frozen baseline (`schema.sql` .. `roles.sql`) if the database is empty (seeding only when `MIGRATE_SEED=1`), and otherwise applies any unrecorded `bloodride/db/migrations/NNNN_*.sql` in order.

## Things that bit us, so they do not bite you

- **Uploads and `.vapid` ownership.** Both `/app/backend/uploads` and `/app/backend/.vapid` are mounted as named volumes. Docker initializes a fresh named volume from the image directory's ownership, so `backend/Dockerfile` creates and `chown`s both directories to `bloodride` (uid 10001). Otherwise `notify.py` hits `PermissionError` on `private_key.pem`.
- **Daemon permission errors.** If `docker compose down` answers `permission denied`, restart the host daemon (`sudo systemctl restart docker`).
- **`API_ORIGIN` is a build argument.** Next.js compiles `/api` rewrites at build time (`API_ORIGIN=http://api:8000`).

## Reproducible verification

```bash
docker compose -f bloodride/docker-compose.yml config --quiet
docker compose --env-file bloodride/.env.example -f bloodride/docker-compose.prod.yml config --quiet
docker run --rm --network none -v "$PWD/bloodride/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2-alpine caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
bash start.sh check 6
```
