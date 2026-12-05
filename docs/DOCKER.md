# Docker

The whole system on one machine: database, API, website. Use it for the lab demo, for a deploy, and for a
teammate whose laptop fights with Python or Node. **Do not use it for daily development**: `./run.sh` with
hot reload is faster, and the Android app is built on the host either way (the SDK is 2 GB and your phone
has to be reachable from the host, not from a container).

```bash
cd bloodride

# the demo: sample data, demo accounts, ready to show
MIGRATE_SEED=1 docker compose up --build -d
open http://localhost:3000

# a pilot: empty database
docker compose up --build -d

docker compose logs -f api        # watch the API
docker compose down               # stop (the database volume survives)
docker compose down -v            # stop and throw the data away
```

## What runs

| Service | Image | Port | Notes |
|---|---|---|---|
| `web` | `Dockerfile.web` | 3000 | Next.js production build, `/api` forwarded to the API container |
| `api` | `Dockerfile.api` | 8000 | Python 3.12, runs `scripts/migrate.sh` before it starts serving |
| `db` | `postgis/postgis:16-3.4` | **5434** | Postgres 16 with PostGIS, named volume `pgdata` |

The database is on **5434, not 5433**, on purpose: `./run.sh` already owns 5433 on a developer laptop, and
two databases fighting over one port is a ten minute detour nobody needs.

## Migrations on boot

The API container does not assume the database is ready. On start it runs `scripts/migrate.sh`, which:

- builds everything from the baseline if the database is empty (seeding only when `MIGRATE_SEED=1`);
- otherwise applies only the migrations that are not yet in `schema_version`, in order.

That is also how you update a live pilot: deploy the new image, and the migrations run. Nothing is dropped.

## Things that bit us, so they do not bite you

- **Uploads.** The slip photos live in a named volume mounted at `/app/backend/uploads`. A fresh volume
  copies the ownership of the directory in the image, so the image creates that directory as the
  unprivileged user (uid 10001). Get this wrong and every request fails with
  `PermissionError: /app/backend/uploads/...`, which looks like a database bug and is not.
- **The daemon on this machine** refuses `docker stop`, `docker kill` and therefore
  `docker compose down` with `permission denied`, even for containers it started itself. If that happens,
  clear it with `sudo systemctl restart docker` (or run the compose command with `sudo`), then bring the
  stack up again. It is a host problem, not a project problem.
- **Do not publish 5433** for the compose database. See above.
- **`API_ORIGIN` is a build argument, not only an environment variable.** Next compiles the `/api` rewrite
  into the build, so a container built without it proxies every call to `127.0.0.1:8000`, which inside the
  container is nothing. The symptom is a 500 on every API call while the API itself is healthy.

## Both ways must pass the same checks

Whichever way you run it, the work is not done until these pass against it:

```bash
# against the containers (default ports)
bash scripts/phase1_flow.sh
bash scripts/contract_check.sh
bash scripts/web_check.sh

# against ./run.sh (default ports)
# the same three commands, nothing to change
```

If you run a stack on other ports, point the checks at it instead of guessing: `API_URL`, `WEB_URL` and
`CONTRACT_API` are read by those scripts, and they take the database from `DATABASE_URL`.

## What is verified

Built and running on this machine: three services up and healthy, the demo database seeded with 3,002
donors, the API answering on :8000, the website on :3000. `scripts/contract_check.sh` passes 19 of 21
lines and `scripts/phase1_flow.sh` stops at the first request, because of the uploads ownership bug above:
the running image was built before the fix and the daemon would not recreate it here.

**What to do about it in one line:**

```bash
sudo docker compose down && MIGRATE_SEED=1 docker compose up -d --build
```

Then `bash scripts/phase1_flow.sh` should pass 20 of 20 and `scripts/contract_check.sh` 21 of 21 against
the containers. Run both before a demo; that pair is the release gate everywhere else in this project.
