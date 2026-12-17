# Package 1: Integrator: merges, reviews SQL, runs the release

Owner: **the integrator**

> The GitHub handle for this package is not set yet. That is the integrator's job, in
> `docs/packages.json`. Until then every review request goes to them.

## Your files

Only these. CI fails a pull request that touches anything else.

```
bloodride/db/schema.sql
bloodride/db/triggers.sql
bloodride/db/routines.sql
bloodride/db/views.sql
bloodride/db/roles.sql
bloodride/db/seed.sql
bloodride/db/build.sh
bloodride/db/pilot_seed.sql
bloodride/db/smoke_test.sql
bloodride/backend/app/__init__.py
bloodride/backend/app/auth.py
bloodride/backend/app/config.py
bloodride/backend/app/db.py
bloodride/backend/app/escalation.py
bloodride/backend/app/events.py
bloodride/backend/app/main.py
bloodride/backend/app/notify.py
bloodride/backend/app/payments.py
bloodride/backend/app/push.py
bloodride/backend/app/ratelimit.py
bloodride/backend/app/route.py
bloodride/backend/app/search.py
bloodride/backend/app/slip_check.py
bloodride/backend/app/sms.py
bloodride/backend/app/routes/__init__.py
bloodride/backend/app/routes/auth.py
bloodride/backend/app/routes/requests.py
bloodride/backend/app/routes/push.py
bloodride/backend/app/routes/devices.py
bloodride/backend/app/routes/dev_sandbox.py
.github/**
AGENTS.md
docs/packages.json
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

1. Fill the GitHub handle for every person in this file (field github). Until then CODEOWNERS routes every review to one account.
2. Turn on branch protection for main: require the ci checks and one approval. Nobody merges their own work.
3. Run preflight on every pull request yourself. Never merge on a description.
4. Own the frozen baseline: six files, and a change there needs 'Baseline change: <why>' in the body.

## Your judgement, not a checklist

Your agent can build the change and pass the checks. It cannot watch a person, decide a
policy, or take responsibility. These are yours, and a viva will ask about them.

1. Decide in writing whether this is demoable to a doctor, with three criteria you invent and defend.
2. For every pull request: does this make a donor's day better, or only the code shorter? Merge on the first.
3. Keep docs/RELEASE.md: what you do if the demo fails at minute two.

## Before you open a pull request

```bash
bloodride check 1        # or: bash start.sh check 1
```

The last line must say `PREFLIGHT PASSED`. Paste it into the pull request. If it says FAILED,
fix the cause, and never delete a test to get past it. Do not merge your own work.

## Read first

1. `AGENTS.md` - the system and the four things we never do.
2. `docs/AGENT_PLAYBOOK.md` - how to work here, and the mistakes that already happened.
3. `bloodride/db/migrations/README.md` - only if your work touches the database.
