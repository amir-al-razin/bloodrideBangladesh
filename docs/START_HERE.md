# Start here (five minutes)

Read this before you open an editor, and give it to your AI agent first. Everything else is in
`AGENTS.md` and `docs/TEAM.md`.

## 1. Get the code

```bash
git clone git@github.com:amir-al-razin/bloodrideBangladesh.git ~/bloodrideBangladesh
```

That is the only place a path appears. Everything after this uses `start.sh`, which finds the repository
by itself, so your current folder never matters.

## 2. Run it

```bash
bash ~/bloodrideBangladesh/start.sh dev      # use this. Reloads as you edit, and picks free ports
bash ~/bloodrideBangladesh/start.sh demo     # containers, for a demo or a deploy only
bash ~/bloodrideBangladesh/start.sh status   # is it up?
bash ~/bloodrideBangladesh/start.sh stop     # stop the containers
```

Both are equal citizens: whatever you change has to pass the same three checks under either one.

`demo` prints when the API is up. Then open <http://localhost:3000>. Demo logins are in `AGENTS.md`.
`demo` needs only Docker; `dev` needs Docker, Python 3.12 and Node 20.

The three known failures, all of them host problems rather than project ones:
- `permission denied` from `docker compose down`: `sudo systemctl restart docker`, then run `demo` again.
- Port 5433 busy: that is `dev`'s database. The compose database is on 5434 on purpose.
- Nothing on 3000: `start.sh status`, then `start.sh demo` again and read the last ten lines.

## 3. Find your work

```bash
cat docs/TEAM.md          # the five surfaces and the handwriting rules
cat docs/packages.json    # which files are yours
```

Do not edit a file outside your package. The check in CI will fail it, and it will name the owner.

Everything else an agent needs is in the four files named at the bottom of this page. There is no message
to send, no setup ritual, and no folder to remember: the repository explains itself and `start.sh` does
the rest.

## 4. Before you ask for review

```bash
bash ~/bloodrideBangladesh/start.sh check <your package number>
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
