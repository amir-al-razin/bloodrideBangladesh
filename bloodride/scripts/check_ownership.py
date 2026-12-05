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


def changed_files(base: str) -> list[str]:
    out = subprocess.run(
        ["git", "diff", "--name-only", f"origin/{base}...HEAD"],
        cwd=ROOT, capture_output=True, text=True, timeout=30, check=False,
    )
    if out.returncode != 0:                    # no origin ref (first push): compare with the merge base
        out = subprocess.run(
            ["git", "diff", "--name-only", "HEAD~1"],
            cwd=ROOT, capture_output=True, text=True, timeout=30, check=False,
        )
    return [line for line in out.stdout.splitlines() if line.strip()]


def matches(path: str, patterns: list[str]) -> bool:
    return any(fnmatch.fnmatch(path, pattern) for pattern in patterns)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--package", required=True, help="the package number from docs/packages.json")
    parser.add_argument("--files-from-git", default="main", help="the base branch to diff against")
    parser.add_argument("--files", nargs="*", help="check these files instead of git")
    args = parser.parse_args()

    spec = json.loads(PACKAGES.read_text())
    packages = spec["packages"]
    shared = spec["shared_always_allowed"]
    if args.package not in packages:
        print(f"unknown package {args.package!r}; known: {', '.join(packages)}")
        return 2

    package = packages[args.package]
    if package.get("state", "").startswith("optional, unassigned"):
        print(f"package {args.package} has no owner yet: {package['state']}")
        print(f"  {package.get('while_unassigned', '')}")
        print("  A pull request here must be opened by the integrator until someone is assigned.")
        return 1
    files = args.files or changed_files(args.files_from_git)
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
