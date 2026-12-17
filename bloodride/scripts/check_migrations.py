#!/usr/bin/env python3
"""The rules for db/migrations, checked mechanically instead of described in a document.

    python3 scripts/check_migrations.py                     # the files themselves
    python3 scripts/check_migrations.py --files a.sql b.sql --baseline-declared

Checks:
  1. a migration is named NNNN_lower_snake.sql
  2. no two migrations share a number
  3. every migration records itself in schema_version, so the database can say what it is
  4. the baseline files (schema/triggers/routines/views/roles/seed) are frozen: a pull request that
     edits one must declare it, which is the signal for the rotating SQL reviewer

Why: the database is shared by everyone, so nobody can own it. What can be owned is the handful of
baseline files that must not change, and the shape of a change. Those two are checked here.
"""
from __future__ import annotations

import argparse
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent.parent      # bloodride/scripts -> repo root
MIGRATIONS = ROOT / "bloodride" / "db" / "migrations"
BASELINE = {
    "bloodride/db/schema.sql",
    "bloodride/db/triggers.sql",
    "bloodride/db/routines.sql",
    "bloodride/db/views.sql",
    "bloodride/db/roles.sql",
    "bloodride/db/seed.sql",
}
NAME = re.compile(r"^(\d{4})_[a-z0-9_]+\.sql$")


def changed_against(base: str, allow_fallback: bool) -> list[str] | None:
    """The changed files, and the base they were diffed against.

    Falling back to HEAD~1 is fail-open (an earlier commit on the branch can touch a frozen baseline file
    and nobody sees it), so it needs --allow-fallback and it prints which base won.
    """
    remote = f"origin/{base}"
    out = subprocess.run(["git", "diff", "--name-only", f"{remote}...HEAD"],
                         cwd=ROOT, capture_output=True, text=True, timeout=30, check=False)
    if out.returncode == 0:
        print(f"  diffing against {remote}")
        return [line for line in out.stdout.splitlines() if line.strip()]
    if not allow_fallback:
        print(f"cannot diff against {remote}: that ref does not exist here.", file=sys.stderr)
        print("  git fetch origin, or pass --allow-fallback to compare with HEAD~1 only.", file=sys.stderr)
        return None
    print(f"  {remote} not found: diffing against HEAD~1 instead (--allow-fallback)")
    out = subprocess.run(["git", "diff", "--name-only", "HEAD~1"],
                         cwd=ROOT, capture_output=True, text=True, timeout=30, check=False)
    if out.returncode != 0:
        print("  no HEAD~1 either: nothing to diff, treating the change set as empty")
        return []
    return [line for line in out.stdout.splitlines() if line.strip()]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--files", nargs="*", help="changed files; defaults to the git diff")
    parser.add_argument("--base", default="main")
    parser.add_argument("--baseline-declared", action="store_true",
                        help="the pull request says 'Baseline change: <reason>'")
    parser.add_argument("--allow-fallback", action="store_true",
                        help="accept HEAD~1 when origin/<base> is missing (a smaller check: say so)")
    args = parser.parse_args()

    problems: list[str] = []
    numbers: dict[str, str] = {}

    for file in sorted(MIGRATIONS.glob("*.sql")):
        match = NAME.match(file.name)
        if not match:
            problems.append(f"{file.name}: name it NNNN_lower_snake.sql")
            continue
        number = match.group(1)
        if number in numbers:
            problems.append(f"{file.name}: number {number} is already used by {numbers[number]}; "
                            f"the highest in use is {max(numbers)}")
        numbers[number] = file.name
        body = file.read_text()
        if f"'{file.stem}'" not in body:
            problems.append(f"{file.name}: must end with "
                            f"INSERT INTO schema_version (version) VALUES ('{file.stem}');")

    changed = args.files
    if changed is None:
        changed = changed_against(args.base, args.allow_fallback)
        if changed is None:
            return 2
    touched_baseline = sorted(set(changed) & BASELINE)
    if touched_baseline and not args.baseline_declared:
        problems.append(
            "these baseline files are frozen: " + ", ".join(touched_baseline) +
            "\n    A new rule belongs in db/migrations/NNNN_name.sql. If the baseline genuinely must\n"
            "    change, write 'Baseline change: <why>' in the pull request body, and get the rotating\n"
            "    SQL reviewer to approve it."
        )

    if problems:
        print("migration check failed:")
        for problem in problems:
            print("  -", problem)
        return 1

    print(f"migration check ok: {len(numbers)} migration(s), baseline "
          f"{'declared changed' if touched_baseline else 'untouched'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
