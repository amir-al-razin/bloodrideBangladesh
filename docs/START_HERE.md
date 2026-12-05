# Start here (five minutes)

Read this before you open an editor, and give it to your AI agent first. Everything else is in
`AGENTS.md` and `docs/TEAM.md`.

## 1. Get the code

```bash
git clone git@github.com:amir-al-razin/bloodrideBangladesh.git
cd bloodrideBangladesh
pwd          # this must end in /bloodrideBangladesh
ls           # you should see README.md, AGENTS.md, bloodride/
```

If `ls` does not show `bloodride/`, stop and clone again. Every "No such file or directory" in this
project so far has been somebody standing in the wrong folder.

## 2. Run it

Change code? Use this, it reloads as you edit:

```bash
cd bloodride && ./run.sh
```

Just want to look and press buttons? Use the containers:

```bash
cd bloodride && MIGRATE_SEED=1 docker compose up --build -d
docker compose ps            # wait until all three say (healthy)
```

Either way, open <http://localhost:3000>. Demo logins are in `AGENTS.md`.

Docker trouble, all of it known:
- `permission denied` on `docker compose down` means the host daemon is stuck:
  `sudo systemctl restart docker`, then up again.
- Port 5433 is used by `./run.sh`. The compose database is on **5434** on purpose.
- Before showing anyone: `bash scripts/phase1_flow.sh` (20 checks) and `bash scripts/contract_check.sh`
  (21 lines). Both must be full.

## 3. Find your work

```bash
cat docs/TEAM.md          # the five surfaces and the handwriting rules
cat docs/packages.json    # which files are yours
```

Do not edit a file outside your package. The check in CI will fail it, and it will name the owner.

## 4. Before you ask for review

```bash
bash scripts/preflight.sh <your package number> --full
```

The last line must say `PREFLIGHT PASSED`. Paste that line into the pull request. Then send it to Amir,
who merges. If the last line says FAILED, fix the cause. Never delete a test to get past it.

## 5. What the agent must read, in this order

1. `AGENTS.md` - what the system is, and the four things we never do.
2. `docs/AGENT_PLAYBOOK.md` - how to work here, and the table of fatal mistakes that already happened.
3. `docs/TEAM.md` - your surface and its judgement tasks.
4. `bloodride/db/migrations/README.md` - only if your work touches the database.

Those four outrank anything either of you decides in chat. If your agent proposes something they forbid,
the files win.
