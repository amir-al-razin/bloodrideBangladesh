"""Writes docs/API.md from the running API's own OpenAPI description.

    .venv/bin/python scripts/api_doc.py        (with the API running on :8000)

Why generate it: a contract written by hand drifts the first week. This one cannot.
"""
import json
import os
import pathlib
import urllib.request

BASE = os.getenv("API_URL", "http://localhost:8000")
OUT = pathlib.Path(__file__).resolve().parent.parent.parent / "docs" / "API.md"

# The dev-sandbox routes are real routes that are absent from the only deployment that matters
# (main.py mounts them only when ENVIRONMENT is not production). They get their own section, never mixed
# into "Everything else", so an integrator can see at a glance what 404s in production.
DEV_GROUP = "Development only (404 in production)"

GROUPS = [
    ("Family (no account)", "/api/requests", "/api/hospitals", "/api/communities"),
    ("Hospital staff", "/api/staff"),
    ("Donor", "/api/alerts", "/api/me"),
    ("Rider", "/api/rider"),
    ("BloodRide team", "/api/ops", "/api/admin"),
    ("Circle leader", "/api/leader"),
    ("Family tracking (private link)", "/api/track"),
    ("Accounts", "/api/auth"),
    (DEV_GROUP, "/api/dev"),
    ("Everything else", "/api"),
]


def group_for(path: str) -> str:
    for name, *prefixes in GROUPS:
        for prefix in prefixes:
            if path.startswith(prefix):
                return name
    return GROUPS[-1][0]


def main() -> None:
    spec = json.load(urllib.request.urlopen(f"{BASE}/openapi.json", timeout=5))
    rows: dict[str, list[tuple[str, str]]] = {}
    for path, methods in sorted(spec["paths"].items()):
        for method, op in methods.items():
            if method not in ("get", "post", "delete", "put", "patch"):
                continue
            summary = (op.get("description") or op.get("summary") or "").strip().splitlines()
            rows.setdefault(group_for(path), []).append(
                (f"`{method.upper()}` `{path}`", summary[0] if summary else "")
            )

    lines = [
        "# API",
        "",
        "Generated from the running API by `bloodride/scripts/api_doc.py`. Do not edit by hand.",
        "",
        "Every route lives under `/api` and answers JSON. Sign-in is a cookie (`br_session`); the family",
        "pages need no account and use a private tracking link instead.",
        "",
        "Routes in the **Development only** section are mounted only when `ENVIRONMENT` is not",
        "`production`/`prod`/`staging`/`pilot`, and answer 404 in production or any other deployment.",
        "",
    ]
    order = [name for name, *_ in GROUPS]
    for name in order:
        if name not in rows:
            continue
        lines += [f"## {name}", ""]
        if name == DEV_GROUP:
            lines += [
                "The demo tools. `app/main.py` mounts this router only when `ENVIRONMENT` is not",
                "`production`, so every one of these answers **404** in a pilot deployment. They exist so a",
                "demo can fast-forward a rest timer or impersonate a role without touching the database.",
                "",
            ]
        lines += ["| Route | What it does |", "|---|---|"]
        lines += [f"| {route} | {what} |" for route, what in rows[name]]
        lines.append("")
    OUT.write_text("\n".join(lines))
    print(f"wrote {OUT} with {sum(len(v) for v in rows.values())} routes")


if __name__ == "__main__":
    main()
