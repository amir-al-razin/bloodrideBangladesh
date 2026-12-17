#!/usr/bin/env python3
"""Checks that a pull request stays inside its work package.

    python3 scripts/check_ownership.py --package 3 --files-from-git main

Reads docs/packages.json, compares the changed files with the package's allowlist and the shared
files, and exits non-zero with a list of the files that are out of bounds.

Why this exists: six people, each with an AI, will all edit a shared file "just quickly" unless
something red says no. A document does not. A failing check does.
"""
from __future__ import annotations

import argparse
import fnmatch
import json
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent.parent   # bloodride/scripts -> repo root
PACKAGES = ROOT / "docs" / "packages.json"


def changed_files(base: str, allow_fallback: bool) -> list[str] | None:
    """The changed files, and a line saying what they were diffed against.

    The fallback to HEAD~1 is fail-open: on a multi-commit branch it checks the last commit and calls the
    rest inside the package. So it is opt-in (--allow-fallback), it says so out loud, and a missing
    origin/<base> is an error (exit 2) rather than a quieter, smaller check.
    """
    remote = f"origin/{base}"
    out = subprocess.run(
        ["git", "diff", "--name-only", f"{remote}...HEAD"],
        cwd=ROOT, capture_output=True, text=True, timeout=30, check=False,
    )
    if out.returncode == 0:
        print(f"  diffing against {remote}")
        return [line for line in out.stdout.splitlines() if line.strip()]
    if not allow_fallback:
        print(f"cannot diff against {remote}: that ref does not exist here.", file=sys.stderr)
        print("  Fetch it (git fetch origin) so the check covers the whole branch.", file=sys.stderr)
        print("  If you really mean the last commit only, pass --allow-fallback and say so in the pull",
              file=sys.stderr)
        print("  request: the result is then a smaller check than the gate promises.", file=sys.stderr)
        return None
    print(f"  {remote} not found: diffing against HEAD~1 instead (--allow-fallback)")
    out = subprocess.run(
        ["git", "diff", "--name-only", "HEAD~1"],
        cwd=ROOT, capture_output=True, text=True, timeout=30, check=False,
    )
    if out.returncode != 0:                    # the first commit of a repository: nothing to compare
        print("  no HEAD~1 either: nothing to diff, treating the change set as empty")
        return []
    return [line for line in out.stdout.splitlines() if line.strip()]


def matches(path: str, patterns: list[str]) -> bool:
    return any(fnmatch.fnmatch(path, pattern) for pattern in patterns)


def repo_files() -> list[str]:
    """Everything in the repository that a pull request could touch: tracked and new, ignored excluded."""
    out = subprocess.run(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard"],
        cwd=ROOT, capture_output=True, text=True, timeout=30, check=False,
    )
    return sorted({line for line in out.stdout.splitlines() if line.strip() and (ROOT / line).exists()})


def report_unowned(packages: dict, shared: list[str]) -> int:
    """The file that has no owner is the one that gets edited by nobody and reviewed by nobody.

    This mode exists so "every file in the repository has an owner" is a command, not a claim. It is what
    keeps the ownership list honest as new waves add files, and it is cheap enough to run in CI.
    """
    files = repo_files()
    orphans = [
        path for path in files
        if not matches(path, shared) and not any(matches(path, p["allowed"]) for p in packages.values())
    ]
    print(f"ownership map: {len(files)} file(s) in the repository, {len(orphans)} with no owner")
    if not orphans:
        print("  every file matches a package's allowed list or shared_always_allowed")
        return 0
    print("\n  no owner:")
    for path in orphans:
        print(f"    {path}")
    print("\n  Add it to a package's allowed list, or to shared_always_allowed, in docs/packages.json,")
    print("  with a one-line reason. Then run bloodride/scripts/gen_codeowners.py.")
    return 1


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--package", help="the package number from docs/packages.json")
    parser.add_argument("--unowned", action="store_true",
                        help="the whole repository: is every file owned by a package or shared ground?")
    parser.add_argument("--files-from-git", default="main", help="the base branch to diff against")
    parser.add_argument("--files", nargs="*", help="check these files instead of git")
    parser.add_argument("--allow-fallback", action="store_true",
                        help="accept HEAD~1 when origin/<base> is missing (a smaller check: say so)")
    args = parser.parse_args()

    spec = json.loads(PACKAGES.read_text())
    packages = spec["packages"]
    shared = spec["shared_always_allowed"]
    if args.unowned:
        return report_unowned(packages, shared)
    if not args.package:
        parser.error("--package is required (or --unowned for the whole repository)")
    if args.package not in packages:
        print(f"unknown package {args.package!r}; known: {', '.join(packages)}")
        return 2

    package = packages[args.package]
    if package.get("state", "").startswith("unassigned"):
        print(f"package {args.package} has no owner: {package['state']}")
        print("  Assign it in docs/packages.json before opening a pull request here.")
        return 1
    files = args.files
    if files is None:
        files = changed_files(args.files_from_git, args.allow_fallback)
        if files is None:
            return 2
    if not files:
        print("no files changed")
        return 0

    out_of_bounds = [
        f for f in files
        if not matches(f, package["allowed"]) and not matches(f, shared)
    ]
    def owner_of(path: str) -> str | None:
        for number, spec_ in packages.items():
            if matches(path, spec_["allowed"]):
                return number
        return None

    print(f"package {args.package}: {package['owner']} - {len(files)} file(s) changed")
    if not out_of_bounds:
        print("  every file is inside the package or shared ground")
        return 0

    print("\n  out of bounds:")
    for path in out_of_bounds:
        whose = owner_of(path)
        hint = f" (package {whose} belongs to {packages[whose]['owner']})" if whose else ""
        print(f"    {path}{hint}")
    print(
        "\n  Either move this change into its own pull request, or ask that owner to make it."
        "\n  A file that must change for everyone goes in docs/packages.json first, with a reason."
    )
    return 1


if __name__ == "__main__":
    sys.exit(main())
