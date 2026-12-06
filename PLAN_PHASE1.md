# Phase 1 build plan

*Written 1 December 2026. Derived from [`PROJECT.md`](PROJECT.md). If the two ever disagree, `PROJECT.md` wins and this file gets fixed.*

Eight slices, 46 tasks. Every slice ends with something you can demo to a person who has never heard of BloodRide.

## What phase 1 is

**One donor, one bag, one ride, end to end, in a browser, on one laptop, and no phone number is ever visible.**

The demo sentence, said out loud at the end of phase 1:

> "A family sent this request two minutes ago with a photo of their doctor's slip. The blood bank approved it. This alert went to their university circle first, then to donors 5 km away. This donor accepted, the two health questions passed, a rider took the trip, the pickup code matched, the family watched him arrive, the counter scanned him in, the lab took the bag, staff pressed Donated, the rest timer unlocked the ride home, and the drop-off code closed the trip. Nobody paid the donor. Nobody saw a phone number. His next eligible date moved to March on its own."

If that sentence is true, phase 1 is done. Everything below exists to make it true.

## Status, end of 5 December 2026

Landed, tested, and demoable today. Every screen below was opened in a real browser and read.

| Slice | What is in |
|---|---|
| 0 | All five: four roles with policies, 3,000-donor seed, index evidence, throwaway test database |
| 1 | All seven: community, proven membership, family code on the request form, round 0, referral rows, leader console |
| 2 | S2-1 and S2-2. The number reveal is deleted and masked messages work both ways. S2-3 (report/block) and S2-4 (ops relay) are still open |
| 3 | S3-1, S3-2, S3-3, S3-4, S3-5: verdict table, table-driven questions, the gate inside `accept_request`, the two questions before a yes, and the date in words on the donor's page |
| 4 | S4-1 to S4-5 and S4-9: fare quote, rider dispatch with the race lock, three codes, rider console, no address before accept, append-only payouts. S4-6 (checklist) is done. S4-7 (live map) and S4-8 (car fallback) are done as an ops action, not a map |
| 5 | All six: arrival code, three outcome buttons, the 20-minute rest enforced by the database, donation and 90-day date, certificate and attendance letter, next-day check-in |
| 6 | S6-1 to S6-4 on the web, **and in native Android**: two apps (donor, rider) from one codebase, built and run on the emulator, driven by hand through sign-in, an alert, the journey, a trip, the rest timer, the way home and the drop-off code. S6-5 (quiet hours, distance) is still open |
| 7 | S7-1 (ops attention queue), S7-2 (the five reports), S7-3 (index evidence), S7-4 is not started, S7-5 is not started |

Still open: S2-3, S2-4, S6-5, S4-7 (a real map, rather than the watchdog list), plus S7-4 and S7-5.

## In and out of scope

| In phase 1 | Why |
|---|---|
| Donor and rider surfaces as phone-shaped web pages, installable, full-screen alerts | An alert must be loud and one-handed. A native app is phase 2 |
| Circles, referral, health gate, masked messages, ride dispatch, counter, after-care | The whole journey |
| Real privilege separation in the database | Course marks, and a rider must not read donor health |
| Five analytical queries and index evidence | Course marks |
| Seed scaled to thousands of rows | The brief asks for it and the index evidence needs it |

| Out of phase 1 | Why |
|---|---|
| Native Kotlin Android apps | Phase 2. Same API, so nothing is wasted |
| Real bKash, real money | Recorded payments only. No live money during a demo |
| SMS, Telegram, push to a physical phone | Needs https and a public server. Phase 2 |
| OCR on the slip | Staff read every slip by eye anyway, that is the design |
| More hospitals | One pilot hospital is the plan. `hospital_id` already generalises |
| The marketing site, bloodridebd.com | A separate repository, live on Cloudflare, no database. Set aside on 5 Dec: nothing in this plan touches it |

## What the ride apps taught us, and what we refused

Researched with `agent-browser` on 1 December 2026: Pathao Bike (`pathao.com/bike`) and Uber's public pages. Honest finding: these are marketing pages, not engineering documents. They confirm the shape of the flow and the complaints, not the internals. The useful part was the shape and the recurring user complaints.

| Pattern | Where it comes from | What we do with it |
|---|---|---|
| Four steps: request, wait, connect, ride | Pathao Bike front page | Matches our flow. Keep it to four steps on the family page |
| Fare shown before you confirm | Pathao, Uber | The family sees the fare before approving a bag. No haggling at the kerb |
| One-time code at pickup | Both | We already have `pickup_code` and `dropoff_code` columns. Use them, both legs |
| Numbers masked, calls relayed | Both | Forces the phone-number reveal to die. It becomes slice 2 |
| Report an issue from history, refund trail | Pathao FAQ | Becomes our misuse report and blocked number |
| Rider payout history, paid on time | Pathao rider pitch | Becomes an append-only `payout_entry`, never editable |
| "My rider did not bring the spare helmet" (a standing FAQ complaint) | Pathao FAQ | A rider checklist before pickup: spare helmet, charged phone. Ticked, logged, visible to ops |
| Surge and multiplier pricing | Uber | **Refused.** A blood ride has one fixed, published fare |
| Star ratings for people | Uber | **Refused.** Nobody is rated for a gift |
| Batching many requests to one rider | Uber | **Refused.** A donor never waits in a pool |
| Bidding or auctions | Uber, Pathao | **Refused.** First accept wins, row lock, no auction |
| Rider sees the exact door before accepting | Common design | **Refused.** The rider sees the area and distance, not the house, until the trip is accepted |

The rule behind all five refusals: the donor is not a customer being matched to supply, they are a guest being escorted. Logistics tools optimise throughput. We optimise the donor never regretting it.

## The picture

```mermaid
flowchart TD
  A["1. Family scans the hospital poster<br/>sends request + photo of the doctor's slip"] --> B{"2. Blood bank approves?"}
  B -- "no, 5 / 15 / 60 min" --> B2["Ops team chases the blood bank<br/>never auto-approved"]
  B2 --> B
  B -- "yes" --> C["3. Round 0: the circle the family named<br/>then 5, 10, 20, 35 km"]
  C --> D["4. Donor gets a full-screen alert<br/>two health questions, then 'I can donate'<br/>first press wins"]
  D --> E["5. Ride: fare quoted, rider accepts<br/>checklist, pickup code, live map"]
  E --> F["6. Counter: arrival code, lab decides<br/>staff press Donated / Not today / Can't accept"]
  F --> G["7. Rest timer 20 min unlocks the ride home<br/>drop-off code closes the trip"]
  G --> H["8. Donation recorded: 90-day date moves<br/>certificate, attendance letter, next-day check-in"]
```

```mermaid
flowchart LR
  S0["Slice 0<br/>foundations"] --> S1["Slice 1<br/>circles + referral"]
  S0 --> S2["Slice 2<br/>privacy"]
  S1 --> S3["Slice 3<br/>health gate"]
  S2 --> S3
  S3 --> S4["Slice 4<br/>ride"]
  S4 --> S5["Slice 5<br/>counter + after"]
  S5 --> S6["Slice 6<br/>donor surface"]
  S5 --> S7["Slice 7<br/>ops + marks"]
```

Slices 1 and 2 are independent and can run in parallel, by different people, in different files. That is the only real parallelism in the plan; everything else touches the same tables.

---

## Slice 0: Foundations

**Goal:** the ground everything else stands on, so no later slice has to stop and repair it.
**Demo:** `cd bloodride && bash scripts/test.sh` rebuilds a clean database, prints the row counts, and 40+ tests pass. Then the same query run as a donor role returns nothing, and as ops returns rows.

| # | Task | Actor | Package | Depends on | Done when |
|---|---|---|---|---|---|
| S0-1 | Four database roles: ops, hospital staff, donor, rider. Grants that genuinely differ | ops, staff, donor, rider | 1 | - | `psql` as the donor role cannot read another donor's row |
| S0-2 | Row-level security policies on donor, mission, trip, message | donor, rider | 1 | S0-1 | A rider query returns only their own trips, proven by a test |
| S0-3 | Scale the seed: 3,000 donors, 300 requests, thousands of alerts, 6 circles | all | 1 | S0-1 | `SELECT count(*)` prints thousands, build stays under 5 seconds |
| S0-4 | Index evidence harness: `scripts/explain.sh` writes before/after plans | ops | 5 | S0-3 | Two plan files land in `docs/evidence/`, the second is faster |
| S0-5 | Test isolation: `bloodride/scripts/test.sh` builds a scratch database, and the flaky overdue test is fixed | all | 1 | - | Suite passes on a machine that already has data |

## Slice 1: Circles and referral

**Goal:** a request can be aimed at people who know each other, before any map circle is drawn.
**Demo:** a family picks Islamic University of Technology; the alert reaches IUT donors in Chattogram before it reaches a donor standing outside the hospital.

| # | Task | Actor | Package | Depends on | Done when |
|---|---|---|---|---|---|
| S1-1 | `community` table with kind (institution, area, club), replacing the single-purpose `campus` | all | 1 | S0-1 | Existing donors keep their circle through the rebuild |
| S1-2 | `community_member` with how membership was proven: invite code or institute email | donor, leader | 1 | S1-1 | A donor cannot join by typing a name; a test proves it |
| S1-3 | A request carries a claimed circle, and the claim is only honoured with a valid invite code | family, ops | 5 | S1-2 | An unproven claim is stored as unverified and round 0 is skipped |
| S1-4 | Round 0 inside `send_alert_wave`: circle members first, distance rounds as they are | donor | 5 | S1-3 | Test: circle member at 40 km is alerted in round 0, stranger at 1 km in round 1 |
| S1-5 | Leader console: member count, availability, remove a member. Never any health | leader | 3 | S1-2 | Leader sees counts, and a query for health returns nothing |
| S1-6 | Referral: invite code per person, referral row, landing page that arrives with the circle filled in | donor | 2 | S1-2 | One donor invites another, and the invitee lands inside the circle |
| S1-7 | Honour counters: joins, lives helped. No money, and the inviter never learns the outcome | donor | 4 | S1-6 | Test: the inviter's page shows "joined", never donated or rejected |

## Slice 2: Privacy

**Goal:** the number reveal dies, and the two sides can still talk.
**Demo:** the family page no longer contains any phone number. A message arrives from the donor, worded by them, and the thread closes the moment the bag is taken.

| # | Task | Actor | Package | Depends on | Done when |
|---|---|---|---|---|---|
| S2-1 | Delete the reveal route, the reveal panel, and the "show all numbers" button | family | 3 | - | `/api/track/<token>/donors` answers 410, test asserts it |
| S2-2 | `message` table and API: short messages tied to a request, closed when the request closes | family, donor | 5 | - | Both sides exchange messages, and a closed request refuses new ones |
| S2-3 | Donor side notice when a message arrives, one-tap report, two reports block the number | donor, ops | 4 | S2-2 | Test: second report sets `is_blocked` on the requester |
| S2-4 | Ops relay: a "please call the family" request lands in the ops queue with both numbers, not in the app | ops | 3 | S2-2 | Ops sees the pair, donor sees only "we are calling you" |

## Slice 3: Health gate

**Goal:** a donor who should not donate today cannot accept, and nobody ever stores their answers.
**Demo:** the same donor who accepted yesterday is refused today with "you can donate from 12 March", and a clinician cannot find the word haemoglobin anywhere in the database.

| # | Task | Actor | Package | Depends on | Done when |
|---|---|---|---|---|---|
| S3-1 | `health_verdict`: donor, can donate / wait until / cannot, valid until. No answers, ever | donor | 1 | S0-1 | Table has no column that could hold an answer |
| S3-2 | Questionnaire driven by a rules table, asked at sign-up and again every three months | donor | 2 | S3-1 | Changing a rule row changes the verdict, no code change |
| S3-3 | Two pre-accept questions; any bad answer turns the verdict into wait or cannot | donor | 2 | S3-2 | Test: a donor with a fever today cannot press accept tomorrow either |
| S3-4 | Gate inside `accept_request`, not in the browser | donor | 5 | S3-1 | Test: calling the procedure directly with a bad verdict raises an error |
| S3-5 | "Can I donate today" line on the donor home, with the date | donor | 4 | S3-1 | Donor sees the date in words, not a boolean |

## Slice 4: Ride

**Goal:** the donor is physically moved, and the family can see it happening.
**Demo:** a rider accepts in one tap, the donor gives four digits, the family watches the dot move, and when no rider takes the trip within five minutes ops books a car and it shows on the same screen.

| # | Task | Actor | Package | Depends on | Done when |
|---|---|---|---|---|---|
| S4-1 | `quote_fare` from `fare_rate`: distance, minutes, floor, printed on the family page before approval | family | 5 | S0-3 | Quote for three sample distances matches the hand calculation |
| S4-2 | `assign_rider`: widening rider search, first accept locks the mission, one active trip per rider | rider | 5 | S4-1 | Race test: two riders accept at once, exactly one wins |
| S4-3 | Rider console, phone-shaped: today's trips, fare, accept, arrived, code entry, complete | rider | 3 | S4-2 | A rider can run a whole trip without leaving the page |
| S4-4 | Pickup and drop-off codes generated on accept, checked server-side, both legs | rider, donor | 1 | S4-3 | Wrong code refused, right code advances the mission |
| S4-5 | Rider sees area and distance only, never the house, until accept | rider | 1 | S4-2 | Test: the pre-accept payload has no address field |
| S4-6 | Rider checklist before pickup: spare helmet, phone charged. Logged | rider, ops | 4 | S4-3 | Unticked checklist blocks "arrived" |
| S4-7 | Live map for family and ops, plus a watchdog: stopped 5 minutes or off route reaches ops | family, ops | 1 | S4-3 | A stalled trip shows red in the ops queue within a minute |
| S4-8 | Car fallback: no rider in five minutes, ops books and pays, trip records the fare with no rider | ops | 2 | S4-2 | Trip closes with a fare and no rider, payout still recorded |
| S4-9 | `payout_entry` append-only trigger: a payout can never be edited or deleted | rider, ops | 1 | S4-2 | Update and delete both raise |

## Slice 5: Counter and after

**Goal:** the handover is witnessed, the rest is enforced, and the donor goes home with proof.
**Demo:** staff scan the arrival code, press Donated, the return ride button stays dead for twenty minutes, then unlocks, and a certificate arrives.

| # | Task | Actor | Package | Depends on | Done when |
|---|---|---|---|---|---|
| S5-1 | Arrival code: staff type or scan the donor's code, mission moves to at_hospital | staff, donor | 2 | S4-3 | Wrong or reused code refused |
| S5-2 | Outcome buttons: Donated, Not today, Cannot accept. No reason is ever typed | staff | 2 | S5-1 | "Cannot accept" stops future alerts for that donor |
| S5-3 | Rest timer: return leg locked for 20 minutes after Donated, unlock raises an event | donor | 1 | S5-2 | Test: early unlock raises, late unlock passes |
| S5-4 | Donation row written on Donated, 90-day date moves by the existing trigger | donor | 1 | S5-2 | Next eligible date is today plus 90 |
| S5-5 | Certificate and attendance letter, printable from the donor page | donor | 4 | S5-4 | Both print on one page, with the hospital name and the date |
| S5-6 | Next-day check-in, and a private thank-you from the family if both sides opt in | donor, family | 4 | S5-4 | Unwell answer reaches the ops queue, not a public wall |

## Slice 6: The donor surface

**Goal:** the donor's whole experience, assembled from what slices 1 to 5 built, shaped like an app.
**Demo:** the page is added to the phone home screen, the phone is locked, an alert takes over the screen, and the donor answers it with one thumb.

| # | Task | Actor | Package | Depends on | Done when |
|---|---|---|---|---|---|
| S6-1 | Installable: manifest, icon, service worker, full-screen alert that survives a locked phone | donor | 4 | S5-1 | Added to a home screen, opens without a browser bar |
| S6-2 | Home: available or paused, next eligible date, lives helped | donor | 4 | S3-5 | Three facts, one thumb, no scrolling needed |
| S6-3 | Alert screen: circle badge, distance, "approved by the blood bank", two questions, accept | donor | 4 | S1-4, S3-3 | Alert to accept in two taps |
| S6-4 | On the way: rider photo, bike plate, code, message thread, "I cannot come anymore" | donor | 4 | S4-4, S2-2 | Cancel reaches ops and frees the standby donor |
| S6-5 | Settings: quiet hours, how far I will travel, pause, language | donor | 4 | S6-2 | Quiet hours suppress an alert, test proves it |

## Slice 7: Ops and marks

**Goal:** the team can run a day of this by hand, and the course evidence exists on disk.
**Demo:** the ops screen shows four late approvals, one stalled trip, one unwell donor, and a report the lecturer would accept.

| # | Task | Actor | Package | Depends on | Done when |
|---|---|---|---|---|---|
| S7-1 | Ops queue: late approvals, stalled trips, unwell donors, blocked numbers, on-duty rota, hotline | ops | 3 | S4-7 | Everything needing a human is on one screen |
| S7-2 | Five analytical queries: median waiting time by hospital, unfilled requests by circle, circle yield, referral tree (recursive), fares per rider | ops | 5 | S0-3 | Each prints a number a doctor would read |
| S7-3 | Index evidence written up: before and after, with the reasoning | - | 5 | S0-4 | Two plans and a paragraph in the report |
| S7-4 | Report skeleton with every numbered heading the brief asks for, and screenshots dropped in per slice | - | 4 | S5-5 | Nothing left to write but the words |
| S7-5 | SRS one page: the eight steps, the rules, the roles | - | 1 | S7-1 | A stranger can read it and predict the system |

---

## The verification ritual, every slice

Nothing is called done until all four have happened. This is how we take decisions from evidence instead of from how the code looks.

1. `cd bloodride && bash scripts/test.sh` on a scratch database. Green, and the new test from this slice is in it.
2. `cd bloodride && bash scripts/api_flow.sh` against the running site. The whole flow still works.
3. A scripted `agent-browser` walkthrough of the slice, with one screenshot saved to `docs/evidence/slice-N/`. If the walkthrough cannot be scripted, the slice is not demoable and is not done.
4. One line in `docs/DECISIONS.md`: what we chose, and what we refused. The refusals matter more than the choices.

## Risks

| Risk | What it does | What we do about it |
|---|---|---|
| Six people, one laptop each, one shared database | Half the team cannot run the demo | `scripts/test.sh` and `run.sh` both build from scratch. Nobody edits a shared database by hand |
| Scope creep back into the website | Marks are for the database | Slices 0, 7 carry the marks. They are not last in this plan for a reason |
| A circle with nobody in it | A family waits for a ghost | Round 0 has a two-minute limit, then distance rounds start anyway |
| Family claims a circle they are not in | Fake urgency aimed at a university | No invite code, no round 0. Stored as unverified |
| Native app started too early | Four weeks lost to Kotlin | Phase 2, after the sentence above is true in a browser |

## Definition of done for phase 1

- The demo sentence at the top is true, in one take, in front of the team
- 40+ tests pass on a scratch database, including the race, the rest timer and the health gate
- No phone number appears anywhere on the family page, checked by reading the network response
- A donor row read by the rider role returns nothing
- Five analytical queries and two query plans are in the report
- `docs/DECISIONS.md` has one line per slice, including the refusals
- `PROJECT.md` "Built so far" is true again
