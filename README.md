# BloodRide

A blood donor in Dhaka only gives blood. We handle everything else: real requests, the ride there and back, privacy, health rules, honour.

**Start here: [`PROJECT.md`](PROJECT.md).** It's the only plan.

| Folder | What it is |
|---|---|
| [`bloodride/`](bloodride/) | The app: database, API, website. How to run it: [`bloodride/README.md`](bloodride/README.md) |
| [`course/`](course/) | What we submitted: DBMS proposal and ER diagram (`DBMS/`), SD proposal (`SD/`), and the backlog |

One command, from any terminal in any folder. It finds the repository itself:

```bash
bash start.sh dev       # use this: reloads as you edit, picks free ports, needs Docker for the database only
bash start.sh demo      # containers, for a demo or a deploy
bash start.sh status    # is it running?
bash start.sh check 4   # the checks that decide whether work is done
bash start.sh onboard   # who holds which package, and what to read first
```

Both end at http://localhost:3000. Demo logins are in `AGENTS.md`, setup detail in `docs/START_HERE.md`.
