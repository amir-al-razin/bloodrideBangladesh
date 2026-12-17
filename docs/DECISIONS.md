# Decisions

One entry per decision, newest last. What we chose, and what we refused. The refusals matter more than the choices, because they are what a reviewer will ask about.

---

## 2026-12-01 - The phone number reveal is removed, not hidden

**Chosen:** the "show all donor numbers" panel and its API route are deleted in slice 2. Families and donors talk through stored short messages and an ops relay.

**Refused:** keeping the panel behind a flag. A flag is a number still sitting in a response body, one developer mistake away from being served.

**Why:** `PROJECT.md` promises the donor's number is never shown. The current build breaks that promise. Promises are cheaper than rewrites, but only if you keep them early.

## 2026-12-01 - No surge, no ratings, no batching, no bidding

**Chosen:** one published fare per trip, first accept wins under a row lock, one rider per mission, no auction.

**Refused:** every mechanism the ride apps use to make a marketplace efficient. Surge pricing, star ratings, pooling several requests onto one rider, and driver bidding all assume the supplier is a customer being optimised. A donor is a guest who agreed to give a part of themselves away.

**Why:** the moment we optimise throughput the way Uber does, the donor becomes a supply unit, and the whole reason they said yes disappears.

## 2026-12-01 - The rider does not see the house before accepting

**Chosen:** before a rider accepts, the payload carries the area and the distance only. The address appears after the lock.

**Why:** a donor's home address, held by a stranger who has not yet committed, is the second-most sensitive thing we hold after health. It costs one `CASE` in a query to withhold it.

## 2026-12-01 - A circle claim without proof gets no round 0

**Chosen:** the family may name a circle on the request, but the claim is honoured only with a valid circle invite code. Otherwise it is stored as unverified and the alert goes straight to the distance rounds.

**Refused:** trusting the claim, and trusting it "just for the pilot".

**Why:** the first thing that would happen is someone claiming to be from IUT to reach that circle's donors. Then the feature is a lie and the circles stop being trusted, which was the entire value.

## 2026-12-01 - Tests run on a throwaway database

**Chosen:** `bloodride/scripts/test.sh` drops and rebuilds `bloodride_test` from `db/build.sql` before every run, and takes the server from `backend/.env` rather than from `PG*` variables.

**Why:** two real failures, the same afternoon. A test failed only because an old request from a demo was sitting in the dev database, and the first version of the script silently connected to a different project's Postgres on port 5432. Both are the kind of false signal that costs a team a day.

## 2026-12-01 - Health stores the verdict, never the answers

**Chosen:** `health_verdict` holds donor, verdict, and the date it must be asked again. There is no column that could hold what they answered.

**Why:** a leaked verdict is embarrassing. A leaked answer is a disease disclosure. The only way to be sure a copy of the database cannot expose one is for it never to exist.

## 2026-12-05 - Row-level security is switched on, but the API still connects as the owner

**Chosen:** four roles (donor, rider, staff, ops) with policies on donor, donor_alert, mission, trip, health_verdict, message and app_user. The API keeps a single connection as the table owner, which is exempt from policies unless `FORCE ROW LEVEL SECURITY` is set. Tests prove the separation by `SET ROLE` and `SET bloodride.uid`.

**Refused:** switching `FORCE` on now. It would need every request to assume a role and set the uid, in the same transaction, with a pool that reuses connections. That is a day of plumbing and a new class of bug, and it is not what the demo needs today.

**Why write it down:** a policy the application connection is exempt from is not protection, it is a claim about protection. The next person must know exactly which one it is. If the API is ever exposed to the internet in phase 1, this becomes the first thing to fix.

## 2026-12-05 - The fare is estimated as 1.4 times the straight line, at 18 km/h

**Chosen:** `road_estimate` multiplies the straight-line distance by 1.4 and divides by 18 km/h for minutes. One function, used by both the quote and the trip row.

**Refused:** a routing service in phase 1. It needs a key, a network call and a failure path, and the number it returns would change the fare by a few taka.

**Why:** it is a placeholder with a shape. When a real route arrives it replaces the inside of `road_estimate` and nothing else moves, including every fare already quoted to a family.

## 2026-12-05 - The circle round does not consume a distance round

**Chosen:** `send_circle_wave` writes round 0 and leaves `search_round` alone. The map rounds stay 1 to 4, exactly as before.

**Why:** a family that proves its circle gets one more chance than a family that cannot, and that is the point of proving it. Numbering the circle as a distance round would have quietly shortened its search.

## 2026-12-05 - A bug the flow test found: every seeded donor had the same verdict

`random()` inside an uncorrelated `LATERAL (SELECT random() AS r)` is evaluated once for the whole scan. All 3,002 donors came out `can_donate`, the health gate looked like it worked, and no test failed because no test asked for a mix. The end-to-end flow did, the first time it went looking for a donor who may not donate.

Fixed by generating the random value in a `FROM (SELECT user_id, random() ...)` subquery. Kept as a note because it is the exact class of bug that a green test suite hides.

## 2026-12-05 - Getting on the bike is not arriving

**Chosen:** three separate codes. The donor gives the rider a pickup code, the donor shows the blood bank counter an arrival code, and the drop-off code closes the trip. The mission stays `en_route` between pickup and the counter.

**Refused:** one code reused for two moments. It would let a rider mark a donor "arrived" from the street outside, and the counter would never have confirmed the person in front of it.

**Why:** the arrival is the only moment where a human at the hospital vouches that the right donor is in the right place. That is worth one extra four-digit number.

## 2026-12-05 - The rest timer is a rule in the database, not a spinner in the browser

**Chosen:** `unlock_return` refuses with `BR030` until `donated_at + rest_minutes`. The rider's page shows the minutes, but the page is not the authority.

**Why:** the 20 minutes exist to protect a person who just lost 450 ml of blood. A browser tab that can be refreshed is not a safety mechanism.

## 2026-12-05 - Names, not numbers, for the people who work the desk

**Chosen:** hospital staff and ops see the donor's full name. Family and donor see each other's first name only, through masked messages.

**Refused:** showing staff a phone number "because they are vetted". Vetted staff still lose phones, and the promise was never "no numbers except".

**Why:** the person at the counter has to match a face to a name, and can do that without a phone number.

## 2026-12-05 - The ops desk can book a car, and that is the fallback

**Chosen:** if nobody takes a trip within five minutes it appears in the attention list, and one press books and pays for a car. The mission keeps `travel_mode = 'self'`, and the booking is recorded once.

**Refused:** an automatic car booking. It spends money, and a human should see the trip before money leaves.

**Why:** the promise is the donor is moved. If the volunteer fleet is empty, the promise still has to hold.

## 2026-12-05 - One active mission per donor, enforced like the rider rule

Found by looking at the ops screen, not by a test: the same donor appeared on two missions at once, one at the counter and one resting. Nothing forbade it. A donor cannot be on the way to two hospitals, so the database now says no with a partial unique index on `mission (donor_id)`, and `donors_in_ring` and `send_circle_wave` skip anyone already on a trip.

**Why it mattered:** the demo looked fine. The rule was missing, and only reading the screens as a person would caught it.

## 2026-12-05 - There is no migration path yet, and it bit us once

Changing `v_live_missions` broke `/api/staff/counter` on the dev database, because the SQL files build a database from empty and the dev database was built before the change. The API answered 500 and the counter page quietly said "Nobody is on the way" because its fetch error was swallowed.

Two things changed in response: the counter and rider pages now show the error instead of an empty list, and `scripts/test.sh` builds a fresh database every run so this class of bug cannot pass tests. A real migration story (numbered files, applied in order) is owed before this leaves one laptop.

## 2026-12-05 - The push handler in the service worker was almost lost

When the donor page was made installable, `public/sw.js` was rewritten with caching and the existing
`push` and `notificationclick` handlers were dropped. Nothing failed, no test noticed, and the web
push feature that was already built would simply have stopped working.

Restored, with a rule written into the file: the push handlers stay, and the cache never touches
`/api/`. A cached alert is stale data, and on a shared phone it is someone else's request.

## 2026-12-05 - The marketing site is set aside

**Chosen:** `bloodridebd.com` and its repository stay exactly as they are. No work in this repository touches them.

**Why:** it is a separate repository deployed by Cloudflare Pages straight from its own branch, it holds no database and no rules, and it is already live. The two projects share a typeface and a name, and nothing else. Pulling it into this monorepo would mean repointing a live deployment for no engineering gain, and merging it now, mid phase 1, would put marketing copy in the same tree as the schema the course marks.

**What it means in practice:** no marketing work, no landing-page copy, no campaigns in this repository. If a screen here refers to the brand, it refers to the name, not to that site. Decided by the team on 5 December 2026.

## 2026-12-05 - Six alerts a week, not three

The donor's weekly cap was written as three. Then the pilot's own demo data ran dry: with one hospital
and a 5 km first ring, the same donors are the nearest ones every time, and three requests in a day
used up every AB- donor inside that ring. The search then alerted nobody and looked broken.

Six is still "a few alerts a week", and it survives a real day at a single hospital. The number is the
donor's to change, and the reason it is not higher is that a donor who is asked too often stops
answering, which is the exact failure this whole project exists to prevent.

## 2026-12-06 - CARTO Positron for the map, and an arrow instead of a dot *(basemap superseded 2026-12-17)*

**Chosen:** CARTO Positron tiles (near-white, sparse labels, no coloured roads), a black pin with a white
cross for the blood bank, and a bike arrow rotated to the direction of travel that glides between
positions. Same map document on the website and inside the app, so there is one implementation to fix.

**Refused:** default OpenStreetMap tiles. They render every shop and label in colour, which is why the map
looked like a random map with two dots dropped on it. Also refused: Google Maps and Mapbox, both of which
need a key and a bill, for a project that needs one quiet basemap.

**Why:** the map has exactly two things worth looking at, where the blood bank is and where the rider is.
A basemap that competes with them is a design failure, not a data problem.

Attribution stays on the map, as CARTO's terms require.

## 2026-12-06 - The route is fetched once and stored, never drawn live

**Chosen:** when a rider accepts, the API asks OSRM for the road between the donor and the hospital, once,
and stores the geometry and the duration on `trip` (migration 0002). The family page draws that line and
shows "about N minutes by road". If the routing server is unreachable, the trip is still perfectly valid:
no line is drawn and the estimate already in the trip is used.

**Refused:** calling a routing service from the browser on every view, and drawing a straight line as if it
were a road. The first makes a demo depend on a stranger's server; the second is a lie that looks like a
feature.

## 2026-12-06 - A rider moving notifies the family, on the stream they already hold

**Chosen:** a trigger on `rider.last_location` sends `pg_notify('live_board', request_id)` for every open
mission of that rider, so the dot rides the same server-sent-event stream as "donor accepted". Measured:
**26 to 27 ms** from the phone's upload to the page's next frame, where the poll gave 0 to 30 seconds
depending on where you landed in the cycle.

**Refused:** raising the poll frequency to fake it. That reads as one bug (battery) and one lie (a page that
looks live but is only lucky).

The check that measures this lives in `scripts/realtime_check.py` and is run by `scripts/web_check.sh` (part of
`preflight.sh --full`), because "it is real time" is a claim until it has a number. Its first version posted identical coordinates, the
trigger correctly did nothing, and the script reported a failure that was its own fault.

## 2026-12-06 - Ayman's branch was harvested, not merged

**Chosen:** his one commit (`0f427be`, home page, FAQ, header nav, request form) could not be merged whole.
It is 44 commits behind, it rewrites three files that have since been rewritten, and one of its new answers
states that donor numbers are shared when a donor opts in, which stopped being true when the reveal was
deleted. Merging it would have restored a promise we removed and deleted the 'urgent' urgency tier that the
escalation rules and the ops board depend on.

What came in: the FAQ (rewritten to today's truth), and his PowerShell guard that only adds PostgreSQL's bin
to PATH when PostGIS is actually installed. What did not: the request form change, the top nav, the home page,
the layout and the CSS, all superseded.

**Why it matters as a habit:** a branch that is a month behind is not "ready to merge", it is a proposal. The
review question is which sentences are still true, not whether the diff applies.

**Branch hygiene, same day:** `sprint-1-prototype` and `stage-1` were fully merged into main and were deleted
on both sides; `homepage-and-ui-updates` was deleted after the harvest. `main` is now the only branch, and it
is the default on GitHub.

## 2026-12-06 - His old improvements branch was read, not merged

`stage-1-improvements` (Kornflaek14, 5 December) is one commit, 45 behind, and touches eighteen files that have
all been rewritten since: routines, staff, track, the board, the service worker. Merging it would have brought
back a design we replaced and lost a month of work in the conflicts.

It did contain two things main still lacks, and they are now written down instead of lost: promoting a backup
donor when the accepted one drops out, and letting an unfilled request expire. Both are bugs 13 and 14, and
the branch is named there as the reference to read.

## 2026-12-06 - Backup promotion, request expiry, and counter sweep live in PostgreSQL

**Chosen:** Three new migrations (`0005_donor_cancel_and_backup_promotion.sql`, `0006_expire_unfilled_requests.sql`, `0007_sweep_stale_counter_missions.sql`) enforce donor dropout -> earliest eligible backup promotion (or reopening to `searching`), automatic expiration of unfilled requests past `needed_by + grace`, and hospital-scoped sweeping of stale counter missions.

**Refused:** Doing backup promotion or stale-mission cleanup in Python route handlers. A second client (Android donor app or background timer) would bypass it and leave families waiting or counters cluttered.

**Why:** Every lifecycle invariant belongs in the database under row locks, verified by `scripts/test.sh` (90 passing tests).

## 2026-12-07 - Vetted riders get pickup-only call access (families remain strictly masked)

**Chosen:** Once a donor accepts a ride and a vetted rider takes the mission, `GET /api/rider/trips/{mission_id}` exposes `donor_phone` strictly while `status = 'en_route' AND pickup_at IS NULL`, powering a one-tap `Call donor` button (`ACTION_DIAL`). The moment the pickup code is confirmed (`pickup_at IS NOT NULL`), `donor_phone` becomes `NULL`.

**Refused:** Forcing a motorbike rider to type in-app chat messages while navigating Dhaka traffic, and exposing donor numbers to families or to riders before accepting a trip.

**Why:** Texting while riding a bike is unsafe and impractical at pickup. Scoping the number to the assigned vetted rider for the pre-pickup window only solves real-world pickup at $0 while keeping families 100% masked (until masked VoIP/call-bridging replaces direct dial in Phase 2).

## 2026-12-17 - OpenFreeMap replaces CARTO Positron (with Esri Leaflet fallback)

**Chosen:** MapLibre GL on both web (`frontend/components/vector-map.tsx`) and Android (`mobile/.../MapView.kt`) loads `https://tiles.openfreemap.org/styles/positron`, with OpenStreetMap (ODbL) and OpenFreeMap attribution kept on the map. When WebGL or vector tiles are unavailable on web, `vector-map.tsx` falls back to Esri World Light Gray Canvas via Leaflet, retaining Esri attribution.

**Refused:** Keeping CARTO Positron (which became API-key gated) or switching to paid Google Maps / Mapbox keys.

**Why:** Same quiet, low-clutter basemap aesthetic across web and Android with zero API-key lock-in or billing, plus a resilient raster fallback when WebGL is disabled.
