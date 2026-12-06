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
.github/**
AGENTS.md
docs/packages.json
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
