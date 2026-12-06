# Package 2: Hospital side: approvals and the counter

Owner: **the hospital-side builder**

> The GitHub handle for this package is not set yet. That is the integrator's job, in
> `docs/packages.json`. Until then every review request goes to them.

## Your files

Only these. CI fails a pull request that touches anything else.

```
bloodride/backend/app/routes/staff.py
bloodride/frontend/app/staff/**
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

1. Mark requests on the queue that arrived since the staff last looked.
2. The arrival code disappears when the trip closes, instead of sitting there.
3. A rejected slip says who rejected it, and when.
4. Make the overdue escalation visible on the page, not only in the ops list.

## Your judgement, not a checklist

Your agent can build the change and pass the checks. It cannot watch a person, decide a
policy, or take responsibility. These are yours, and a viva will ask about them.

1. Sit with a real blood bank person, or an instructor playing one, and let them run the counter without instruction. Every question they ask is a missing word on a screen.
2. Decide how long a family's tracking link keeps working after the request closes, and defend the number.
3. Decide what the donor is told after staff press 'Cannot accept'. Write the sentence.

## Before you open a pull request

```bash
bloodride check 2        # or: bash start.sh check 2
```

The last line must say `PREFLIGHT PASSED`. Paste it into the pull request. If it says FAILED,
fix the cause, and never delete a test to get past it. Do not merge your own work.

## Read first

1. `AGENTS.md` - the system and the four things we never do.
2. `docs/AGENT_PLAYBOOK.md` - how to work here, and the mistakes that already happened.
3. `bloodride/db/migrations/README.md` - only if your work touches the database.
