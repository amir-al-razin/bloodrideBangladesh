# Package 5: Family, ops and the leader console (held by the hospital-side builder until the sixth member returns)

Owner: **the family-and-ops builder**

> The GitHub handle for this package is not set yet. That is the integrator's job, in
> `docs/packages.json`. Until then every review request goes to them.

## Your files

Only these. CI fails a pull request that touches anything else.

```
bloodride/backend/app/routes/track.py
bloodride/backend/app/routes/ops.py
bloodride/backend/app/routes/leader.py
bloodride/backend/app/routes/admin.py
bloodride/frontend/app/track/**
bloodride/frontend/app/ops/**
bloodride/frontend/app/certificate/**
bloodride/frontend/app/leader/**
bloodride/frontend/app/request/**
bloodride/frontend/app/admin/**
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
bloodride/Dockerfile.api
bloodride/Dockerfile.web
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

1. One line under each of the five reports saying what to do with that number.
2. Let the team add and remove the 'on call' numbers; they are read only today.
3. A closed request stays readable for 24 hours, then says it has expired.
4. Decide what the leader console does with a member who is on an active trip.

## Your judgement, not a checklist

Your agent can build the change and pass the checks. It cannot watch a person, decide a
policy, or take responsibility. These are yours, and a viva will ask about them.

1. Show the family tracking page to someone whose relative has been in hospital. Quote their words, not your summary.
2. Decide, and defend, how long a family's link works and what they see when it expires.
3. For each report: who would act on it, and what would they do differently? If nobody would, delete the report.

## Before you open a pull request

```bash
bloodride check 5        # or: bash start.sh check 5
```

The last line must say `PREFLIGHT PASSED`. Paste it into the pull request. If it says FAILED,
fix the cause, and never delete a test to get past it. Do not merge your own work.

## Read first

1. `AGENTS.md` - the system and the four things we never do.
2. `docs/AGENT_PLAYBOOK.md` - how to work here, and the mistakes that already happened.
3. `bloodride/db/migrations/README.md` - only if your work touches the database.
