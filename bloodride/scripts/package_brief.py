#!/usr/bin/env python3
"""Writes docs/packages/<n>_<slug>.md from docs/packages.json.

One file per package, so a person (or their agent) reads exactly one document instead of hunting
through the team file. Generated, never edited by hand: the JSON is the source.
"""
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "docs" / "packages"


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:40]


def main() -> None:
    spec = json.loads((ROOT / "docs" / "packages.json").read_text())
    OUT.mkdir(exist_ok=True)
    for number, pkg in sorted(spec["packages"].items()):
        lines = [
            f"# Package {number}: {pkg['title']}",
            "",
            f"Owner: **{pkg.get('owner_person') or pkg['owner']}**",
            "",
        ]
        if pkg.get("github") is None:
            lines += [
                "> The GitHub handle for this package is not set yet. That is the integrator's job, in",
                "> `docs/packages.json`. Until then every review request goes to them.",
                "",
            ]
        lines += ["## Your files", "", "Only these. CI fails a pull request that touches anything else.", "", "```"]
        lines += pkg["allowed"]
        lines += ["```", "", "Shared ground, anyone may change it:", "", "```"]
        lines += spec["shared_always_allowed"]
        lines += ["```", ""]

        if pkg.get("first_tasks"):
            lines += ["## First tasks, in order", ""]
            lines += [f"{i}. {task}" for i, task in enumerate(pkg["first_tasks"], 1)]
            lines += [""]
        if pkg.get("judgement"):
            lines += ["## Your judgement, not a checklist", "",
                      "Your agent can build the change and pass the checks. It cannot watch a person, decide a",
                      "policy, or take responsibility. These are yours, and a viva will ask about them.", ""]
            lines += [f"{i}. {task}" for i, task in enumerate(pkg["judgement"], 1)]
            lines += [""]

        lines += [
            "## Before you open a pull request",
            "",
            "```bash",
            f"bloodride check {number}        # or: bash start.sh check {number}",
            "```",
            "",
            "The last line must say `PREFLIGHT PASSED`. Paste it into the pull request. If it says FAILED,",
            "fix the cause, and never delete a test to get past it. Do not merge your own work.",
            "",
            "## Read first",
            "",
            "1. `AGENTS.md` - the system and the four things we never do.",
            "2. `docs/AGENT_PLAYBOOK.md` - how to work here, and the mistakes that already happened.",
            "3. `bloodride/db/migrations/README.md` - only if your work touches the database.",
            "",
        ]
        (OUT / f"{number}_{slug(pkg['title'])}.md").write_text("\n".join(lines))
    print(f"wrote {len(spec['packages'])} briefs to {OUT}")


if __name__ == "__main__":
    main()
