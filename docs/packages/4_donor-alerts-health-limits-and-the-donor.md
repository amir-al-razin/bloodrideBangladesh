# Package 4: Donor: alerts, health, limits, and the donor app

Owner: **the donor builder**

> The GitHub handle for this package is not set yet. That is the integrator's job, in
> `docs/packages.json`. Until then every review request goes to them.

## Your files

Only these. CI fails a pull request that touches anything else.

```
bloodride/backend/app/routes/alerts.py
bloodride/backend/app/routes/donors.py
bloodride/frontend/app/donor/**
bloodride/frontend/app/alert/**
bloodride/mobile/app/src/main/java/bd/bloodride/app/ui/DonorApp.kt
```

Shared ground, anyone may change it:

```
docs/**
bloodride/README.md
bloodride/mobile/README.md
README.md
PROJECT.md
PLAN_PHASE1.md
.github/**
course/**
bloodride/db/migrations/**
bloodride/backend/tests/**
bloodride/docker-compose.yml
bloodride/Dockerfile.api
bloodride/Dockerfile.web
```

## First tasks, in order

1. Ask the two health questions before every yes, not only at sign-up.
2. Move quiet hours and travel distance to the first screen; today they hide behind 'change how often we may ask'.
3. A donor who paused alerts should still see the requests they already answered.
4. On the alert page, say which circle the request came from.

## Your judgement, not a checklist

Your agent can build the change and pass the checks. It cannot watch a person, decide a
policy, or take responsibility. These are yours, and a viva will ask about them.

1. Watch one real person who has never seen it sign up and answer an alert. Do not help. Name the three moments they hesitated.
2. Decide what a donor sees when the request fills without them, and whether it leaves them glad they said yes.
3. Read your alert text out loud as if a stranger sent it at eleven at night. If you would ignore it, rewrite it.

## Before you open a pull request

```bash
bloodride check 4        # or: bash start.sh check 4
```

The last line must say `PREFLIGHT PASSED`. Paste it into the pull request. If it says FAILED,
fix the cause, and never delete a test to get past it. Do not merge your own work.

## Read first

1. `AGENTS.md` - the system and the four things we never do.
2. `docs/AGENT_PLAYBOOK.md` - how to work here, and the mistakes that already happened.
3. `bloodride/db/migrations/README.md` - only if your work touches the database.
