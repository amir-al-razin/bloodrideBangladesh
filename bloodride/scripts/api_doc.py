"""Writes docs/API.md from the running API's own OpenAPI description.

    .venv/bin/python scripts/api_doc.py        (with the API running on :8000)

Why generate it: a contract written by hand drifts the first week. This one cannot.
"""
import json
import pathlib
import urllib.request

BASE = "http://localhost:8000"
OUT = pathlib.Path(__file__).resolve().parent.parent.parent / "docs" / "API.md"

GROUPS = [
    ("Family (no account)", "/api/requests", "/api/hospitals", "/api/communities"),
    ("Hospital staff", "/api/staff"),
    ("Donor", "/api/alerts", "/api/me"),
    ("Rider", "/api/rider"),
    ("BloodRide team", "/api/ops", "/api/admin"),
    ("Circle leader", "/api/leader"),
    ("Family tracking (private link)", "/api/track"),
    ("Accounts", "/api/auth"),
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
    ]
    order = [name for name, *_ in GROUPS]
    for name in order:
        if name not in rows:
            continue
        lines += [f"## {name}", "", "| Route | What it does |", "|---|---|"]
        lines += [f"| {route} | {what} |" for route, what in rows[name]]
        lines.append("")
    OUT.write_text("\n".join(lines))
    print(f"wrote {OUT} with {sum(len(v) for v in rows.values())} routes")


if __name__ == "__main__":
    main()
