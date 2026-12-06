# Package 6: Test and release: the adversary

Owner: **the adversary**

> The GitHub handle for this package is not set yet. That is the integrator's job, in
> `docs/packages.json`. Until then every review request goes to them.

## Your files

Only these. CI fails a pull request that touches anything else.

```
bloodride/scripts/**
bloodride/backend/tests/**
AGENTS.md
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

1. Run phase1_flow.sh and web_check.sh, then break the flow on purpose: cancel mid-ride, expire an alert, replay a used code, fill a request twice, open a closed link, refuse location, go offline mid-trip.
2. For each break, add the check that would have caught it.
3. Keep docs/BUGS.md current: what breaks, how to see it, who owns it.

## Your judgement, not a checklist

Your agent can build the change and pass the checks. It cannot watch a person, decide a
policy, or take responsibility. These are yours, and a viva will ask about them.

1. Find three failures our checks cannot catch, and explain why each check was blind.
2. Prove or disprove: a promise in docs/DECISIONS.md that the code breaks while every test stays green.
3. Decide which three bugs would end the demo in front of the instructor. Those get checks first.

## Before you open a pull request

```bash
bloodride check 6        # or: bash start.sh check 6
```

The last line must say `PREFLIGHT PASSED`. Paste it into the pull request. If it says FAILED,
fix the cause, and never delete a test to get past it. Do not merge your own work.

## Read first

1. `AGENTS.md` - the system and the four things we never do.
2. `docs/AGENT_PLAYBOOK.md` - how to work here, and the mistakes that already happened.
3. `bloodride/db/migrations/README.md` - only if your work touches the database.
