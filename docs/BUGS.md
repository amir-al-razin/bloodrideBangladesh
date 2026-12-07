# Bugs

The adversarial role keeps this. A bug nobody wrote down did not happen.

| # | What breaks | How to see it | Who owns it | State |
|---|---|---|---|---|
| 1 | The in-app map has never been seen drawing on a real device | build the rider release, open a trip with a live position | rider | fixed: added explicit `MATCH_PARENT` WebView layoutParams, `100vw`/`100vh`, `invalidateSize()`, and switched from CARTO (API-key gated) to OpenStreetMap tiles; verified live on physical device `25053RT47C` |
| 2 | A donor who cancels mid-ride reaches the rider only on the next 15 s poll | accept a trip, then cancel as the donor | rider | fixed: `GET /api/rider/trips/{id}/events` SSE stream via PostgreSQL `LISTEN live_board` subscribed by `/rider` |
| 3 | Push when the app is closed does not exist; the app polls only while open | kill the app, have a hospital approve a request | nobody yet, needs a Firebase key | open, blocked |
| 4 | Bangla is not implemented anywhere | open any screen | nobody yet | fixed (donor home & settings EN/বাংলা toggle added) |
| 5 | Nothing verifies the certificate prints on one page | print `/certificate/<id>` | family + ops | fixed: `@media print` A4 portrait single-page layout hides header/footer/check-in/buttons and keeps both letters on one page |
| 6 | The API container wedged after ~30 minutes: healthy by Docker's check, answering nothing, including from inside the container | `bloodride status` shows api 000 while `docker ps` says healthy | integrator | fixed: bounded pool (`timeout=10s`, `max_lifetime=1800s`, `max_idle=300s`, `connect_timeout=5s`, `statement_timeout=15s`), 3s `/api/health` timeout returning 503, and SSE disconnect checks |
| 7 | `docker stop` answers `permission denied` on this host, so a stack cannot be recreated without sudo | run `bloodride stop` | integrator | environment, not code |
| 8 | The end-to-end flow said "no round 0" when the AB- donors near one hospital were simply used up by today's runs. The code was right, the check was brittle | `bash scripts/phase1_flow.sh` after twenty runs | package 6 | fixed: the flow now picks the group that still has donors, and says "demo data saturated" instead of blaming the circle |
| 9 | "About 1 minutes by road" | open any tracking page with a one-minute route | package 5 | fixed: singular and plural |
| 10 | The family page said "the map appears once their phone has a position" while the map with the route was already drawn | open a tracking page before the rider's first position | package 5 | fixed: it now says the dot appears, which is what was missing |
| 11 | Missions left at the counter by earlier test runs stay there for ever: five rows on the staff page from AB- donors nobody finished | `/staff`, counter section | package 2 | fixed: migration `0007_sweep_stale_counter_missions.sql`, `POST /api/staff/counter/sweep`, counter button, and pytest |
| 12 | The rider's own map does not rotate the arrow while the screen is open; it only does so on the next poll | accept a trip and watch the arrow | package 3 | fixed: `LocationReporter.latest` updates `RiderApp` immediately on GPS fix and `MapView.kt` creates/rotates marker without resetting bearing on duplicate fixes |

| 13 | If the accepted donor drops out, the backups just sit there. Nothing promotes one, so a family waits while willing donors are already on the list | accept a request, have the donor cancel | package 4 | fixed: migration `0005_donor_cancel_and_backup_promotion.sql` (`donor_cancel_mission`), `POST /api/alerts/{id}/cancel`, donor cancel button, and 4 pytest cases |
| 14 | A request never expires. An open request that nobody fills stays open for ever and keeps appearing on the staff page | `/staff` shows requests from yesterday | package 2 | fixed: migration `0006_expire_unfilled_requests.sql` (`expire_stale_requests`), 30 s search loop + `POST /api/staff/expire-stale`, and 3 pytest cases |

## How to file one

One line, in this table, before you tell anyone. Then add the check that would have caught it, in
`scripts/web_check.sh` or `backend/tests/`, and put the number in the commit message. A bug closed
without a check comes back.
