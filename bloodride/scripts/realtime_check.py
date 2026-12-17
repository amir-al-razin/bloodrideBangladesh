#!/usr/bin/env python3
"""Measures how long a rider's movement takes to reach the family's page.

    python3 scripts/realtime_check.py [api-base]

It holds the same server-sent-event stream the page holds, posts a rider position through the same
endpoint the app uses, and prints the milliseconds until the page would have redrawn. No page, no browser:
just the transport, so the number is about the system and not about a laptop's animation.
"""
import http.client
import json
import os
import sys
import threading
import time
import urllib.parse
import urllib.request

API = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000"
BASE = urllib.parse.urlparse(API)
HOST, PORT = BASE.hostname, BASE.port or 80

# The database is wherever scripts/db_env.sh says it is, not always 5433: with the container stack it is
# 5434, and in CI it is another host entirely. A hard-coded port here made this script a check that only
# worked on one laptop, which is why it was never part of the gate.
DB_HOST = os.getenv("PGHOST") or os.getenv("DB_HOST") or "localhost"
DB_PORT = os.getenv("PGPORT") or os.getenv("DB_PORT") or "5433"
DB_USER = os.getenv("PGUSER") or os.getenv("DB_USER") or "postgres"


def login(phone: str, password: str) -> str:
    body = json.dumps({"phone": phone, "password": password}).encode()
    req = urllib.request.Request(f"{API}/api/auth/login", data=body,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=5) as answer:
        return answer.headers.get("Set-Cookie", "").split(";")[0]


def live_trip(cookie: str) -> tuple[str, int]:
    """The token of a request whose mission has a rider, and that mission's id."""
    req = urllib.request.Request(f"{API}/api/rider/trips", headers={"Cookie": cookie})
    with urllib.request.urlopen(req, timeout=5) as answer:
        trips = json.load(answer)
    for trip in trips.get("active", []):
        return str(trip["mission_id"]), trip["mission_id"]
    raise SystemExit("no active trip with a rider; run scripts/demo_state.sh first")


def main() -> None:
    import subprocess
    pair = subprocess.run(
        ["psql", "-h", DB_HOST, "-p", DB_PORT, "-U", DB_USER, "-d", "bloodride", "-Atc",
         "SELECT r.tracking_token || '|' || u.phone || '|' || m.mission_id FROM mission m "
         "JOIN blood_request r USING (request_id) JOIN app_user u ON u.user_id = m.rider_id "
         "WHERE m.rider_id IS NOT NULL AND m.status IN ('en_route','at_hospital','resting','returning') "
         "ORDER BY m.mission_id DESC LIMIT 1"],
        capture_output=True, text=True, timeout=10, check=True).stdout.strip()
    token, phone, mission = pair.split("|")

    cookie = login(phone, "sprint2-login")
    print(f"stream: {API}/api/track/{token}/events")

    arrived: dict[str, float] = {}

    def listen() -> None:
        conn = http.client.HTTPConnection(HOST, PORT, timeout=30)
        conn.request("GET", f"/api/track/{token}/events", headers={"Accept": "text/event-stream"})
        response = conn.getresponse()
        started = time.time()
        frames = 0
        while time.time() - started < 25:
            line = response.fp.readline()
            if not line:
                break
            text = line.decode(errors="ignore").strip()
            if not text.startswith("data:"):
                continue                      # a comment or a heartbeat
            frames += 1
            if frames == 1:
                continue                      # the snapshot sent the moment the stream opens
            arrived["at"] = time.time()
            break
        conn.close()

    thread = threading.Thread(target=listen, daemon=True)
    thread.start()
    time.sleep(2)                       # let the stream open and deliver its first snapshot

    # a position the way the phone sends it, and it must actually be a different one: the trigger
    # does nothing when the point has not moved, which is correct and was hiding a bad test
    nudge = (int(time.time()) % 97) / 100000
    body = json.dumps({"lat": 23.7412 + nudge, "lng": 90.3925}).encode()
    req = urllib.request.Request(f"{API}/api/rider/me/location", data=body,
                                 headers={"Content-Type": "application/json", "Cookie": cookie})
    sent = time.time()
    with urllib.request.urlopen(req, timeout=5) as answer:
        answer.read()
    print(f"position posted ({(time.time() - sent) * 1000:.0f} ms to accept it)")

    thread.join(timeout=15)
    if "at" not in arrived:
        raise SystemExit("no event arrived on the stream within 15 s")
    total = (arrived["at"] - sent) * 1000
    print(f"the family page would redraw after {total:.0f} ms")
    print("before the trigger, this was 0 to 30000 ms, depending on the poll")


if __name__ == "__main__":
    main()
