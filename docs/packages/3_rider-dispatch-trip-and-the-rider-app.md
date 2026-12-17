# Package 3: Rider: dispatch, trip, and the rider app

Owner: **the rider builder**

> The GitHub handle for this package is not set yet. That is the integrator's job, in
> `docs/packages.json`. Until then every review request goes to them.

## Your files

Only these. CI fails a pull request that touches anything else.

```
bloodride/backend/app/routes/rider.py
bloodride/frontend/app/rider/**
bloodride/mobile/app/src/main/java/bd/bloodride/app/ui/RiderApp.kt
bloodride/mobile/app/src/main/java/bd/bloodride/app/ui/RiderTripScreen.kt
bloodride/mobile/app/src/main/java/bd/bloodride/app/data/Location.kt
```

Shared ground, anyone may change it:

```
docs/**
course/**
README.md
PROJECT.md
PLAN_PHASE1.md
AGENTS.md
.github/**
.gitattributes
.gitignore
start.sh
bloodride/run.sh
bloodride/run.cmd
bloodride/run.ps1
bloodride/docker-compose.yml
bloodride/docker-compose.prod.yml
bloodride/Caddyfile
bloodride/.env.example
bloodride/.dockerignore
bloodride/.gitignore
bloodride/backend/Dockerfile
bloodride/frontend/Dockerfile
bloodride/backend/.env.example
bloodride/backend/requirements.txt
bloodride/backend/run.py
bloodride/PILOT_RUNBOOK.md
bloodride/TECH_STACK.md
bloodride/README.md
bloodride/db/migrations/**
bloodride/backend/tests/**
bloodride/frontend/components/**
bloodride/frontend/lib/**
bloodride/frontend/public/**
bloodride/frontend/app/layout.tsx
bloodride/frontend/app/page.tsx
bloodride/frontend/app/globals.css
bloodride/frontend/app/icon.svg
bloodride/frontend/app/manifest.ts
bloodride/frontend/app/maplibre-worker.mjs/**
bloodride/frontend/app/faq/**
bloodride/frontend/app/flow/**
bloodride/frontend/package.json
bloodride/frontend/package-lock.json
bloodride/frontend/tsconfig.json
bloodride/frontend/next.config.ts
bloodride/frontend/eslint.config.mjs
bloodride/frontend/.gitignore
bloodride/frontend/AGENTS.md
bloodride/frontend/DESIGN.md
bloodride/frontend/PRODUCT.md
bloodride/mobile/**
```

## First tasks, in order

1. The in-app map has never been seen drawing on a device. Open a trip with a live position, screenshot it, put it in docs/evidence/.
2. A donor who cancels mid-ride should reach the rider immediately, not on the next poll.
3. If location permission is refused, say what the rider loses and offer to ask again from the trip screen.
4. Show both legs' fares, and what the rider has earned this week.

## Your judgement, not a checklist

Your agent can build the change and pass the checks. It cannot watch a person, decide a
policy, or take responsibility. These are yours, and a viva will ask about them.

1. Take one real trip on the app, on a bike, in traffic. Write what the app failed to tell you while riding.
2. Would you let a first-year student ride for this with only what the screen shows? If no, name the two most dangerous gaps.
3. Decide the fare-dispute rule: the rider says the drop-off was further than quoted. What does the app do, and who decides?

## Before you open a pull request

```bash
bloodride check 3        # or: bash start.sh check 3
```

The last line must say `PREFLIGHT PASSED`. Paste it into the pull request. If it says FAILED,
fix the cause, and never delete a test to get past it. Do not merge your own work.

## Read first

1. `AGENTS.md` - the system and the four things we never do.
2. `docs/AGENT_PLAYBOOK.md` - how to work here, and the mistakes that already happened.
3. `bloodride/db/migrations/README.md` - only if your work touches the database.
