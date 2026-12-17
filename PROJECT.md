# BloodRide

*Last updated 2026-12-17. This is the only plan. If anything else disagrees with it, this wins.*

## The promise

**A donor's only job is to give blood. Everything else is our job.**

The donor taps **Yes**, gets picked up, and gives blood. They never have to judge whether a request is real, find the hospital, pay anything, fill in a form twice, deal with strangers calling, or worry about their health information. If a donor has to think about anything other than giving blood, that's a bug in BloodRide.

What the donor does:
1. **Taps "I can donate"** on an alert.
2. **Rides** to the blood bank counter.
3. **Gives blood.**

They sign up once (about 2 minutes), and nothing is ever asked twice.

## Every worry a donor has, and how we take it away

| Worry | Today | With BloodRide |
|---|---|---|
| **Is this request real?** | Fake requests, brokers reselling blood | Hospital staff approve every request before any donor hears about it. The alert says "Approved by Dhaka Medical blood bank" |
| **Strangers calling** | Number posted in Facebook groups, calls at 2 am for months | The donor's number is **never** shown to families. Family and donor talk through masked messages in the app, which close after the donation; an assigned, vetted rider gets a one-tap call number strictly between accept and pickup |
| **Pressure** | Begging, guilt, insults after saying no | "Not this time" needs no reason and nobody sees it. Report and block in one tap |
| **Too many alerts** | Requests every day in every group | A few alerts a week at most, never during the 90-day rest, never in quiet hours. One switch to pause |
| **Getting there** | Traffic, fare, getting lost inside a huge hospital | A ride there and back, to the **exact counter** ("Building 2, 3rd floor, counter 5") |
| **Money** | Asked to pay for transport, sometimes for tests | The donor pays **nothing**, ever |
| **Waiting and paperwork** | Hours in the queue, the same paper form every time | The blood bank knows they're coming. Show the code, the form is already filled, skip the queue |
| **Am I allowed to donate?** | Unsure of the rules | The app tracks it: "You can donate" or "You can donate from 12 March". No judgement |
| **Health secrets** | Fear a test result becomes gossip | We store only "can donate / wait / can't", never answers or diseases. Any test problem is told by the blood bank's doctor face to face |
| **Safety on the way** | Alone, at night, with a stranger | Checked riders, a PIN at pickup, every trip watched by our team |
| **After donating** | Dizzy, no food, nobody checks | Juice and snacks at the counter, ride home after the 20-minute rest, "How are you feeling?" the next day |
| **Missing class or work** | Absence counted against them | An attendance letter from the hospital, in one tap |
| **Honour** | Nobody knows, or it's turned into a show | A private thank-you from the family (if both want it), a certificate, "lives helped", recognition in their own community. Never a public ranking |
| **Dignity** | Treated as a resource, chased | The donor's choice is final. No pressure, no blame, no public "who said no" |
| **Who is this family?** | A stranger | Communities: "This request is from someone in your IUT community". Every request is hospital-approved |

**What we never take on:** the medical test. Every bag is tested by the blood bank by law (HIV, hepatitis B and C, syphilis, malaria).

## The whole process

| # | What happens | Donor's effort | Built? |
|---|---|---|---|
| 1 | **Once:** the donor signs up (blood group, area, last donation), answers the health questions, joins communities | 2 min, once | Yes |
| 2 | The family scans the QR poster at the hospital, sends the request with a photo of the doctor's slip. No account needed | None | Yes |
| 3 | Hospital staff approve or reject. If late (5 / 15 / 60 min by urgency), our team is alerted and chases the blood bank. Never auto-approved | None | Yes |
| 4 | The system picks donors: right group, allowed to donate, not alerted too often, not in quiet hours. Their community first, then nearby within 5, 10, 20, 35 km | None | Yes |
| 5 | Alert: "AB− needed at Dhaka Medical, 3 km. Approved by the blood bank. From your IUT community." | **Tap Yes** | Yes (browser + Android) |
| 6 | Two quick checks ("Feeling well today? Any medicine this week?") so there's no wasted trip | 2 taps | Yes |
| 7 | A rider is matched and picks the donor up. The blood bank is told who's coming | **Ride** | Yes |
| 8 | At the counter: show the code, form already filled, no queue | Show phone | Yes |
| 9 | The bank's check-up (weight, pressure, haemoglobin), then donation and testing | **Give blood** | Outside the app |
| 10 | Staff tap the result: **Donated**, **Not today** or **Can't accept** (no reason typed) | None | Yes |
| 11 | Rest, snacks, ride home. The 90-day rest starts. Certificate, letter and thank-you arrive in the app | None | Yes |
| 12 | Next day: "How are you feeling?" If unwell, our team calls | 1 tap | Yes |

## Communities (trusted, known people)

People trust people they know, and donors say yes more often to "someone from IUT needs you".

- **Kinds:** institution (university, office), area, blood club or volunteer group.
- **Joining has to be proven**, or anyone could claim to be from IUT:
  - institution email (a code sent to `@iut-dhaka.edu`)
  - an invite code from the community's leader
  - area, matched to the saved location (weak, used only for ordering)
- **In the search:** the family can choose a community. Its members are alerted first (round 0), then the normal distance rounds start 5 minutes later.
- **The leader** can remove members and see how many are available, never anyone's health.

## Donor health

No app can know if someone has HIV. The blood bank's test is the real safety net. The app's job is to stop wasted trips and protect privacy.

1. **Questions at sign-up, repeated every 3 months, and two quick ones before each Yes.** The result is "can donate", "wait until (date)", or "can't donate".

   | Question | If yes |
   |---|---|
   | Age under 18 or over 60, or weight under 45 kg? | Can't donate |
   | Fever, cold or antibiotics in the last 2 weeks? | Wait 2 weeks |
   | Tattoo, piercing, surgery or transfusion in the last 6 months? | Wait 6 months |
   | Ever told you have HIV, hepatitis B or C, a blood disorder, heart disease or cancer? | Can't donate, permanently |
   | Ever injected drugs? | Can't donate, permanently |

   The list must be checked against a real blood bank's donor form.

2. **The blood bank checks and tests** as it always does. Staff tap Donated / Not today / Can't accept, and never type a disease.
3. **"Can't accept" stops future alerts.** The bank's doctor tells the donor why, privately.

**Privacy:** the database stores only the result, never the answers. Families, riders and community leaders never see any health information.

## The ride

The donor never books, pays, explains the address or haggles. The ride is part of saying Yes.

**Riders:** volunteer students with motorbikes, the fastest way through Dhaka traffic. Before their first ride, each rider is checked:
- NID, driving licence, bike papers
- a photo
- a university or community that vouches for them
- a short briefing: spare helmet, never ask for a number, no health talk

| # | What happens | Donor does |
|---|---|---|
| 1 | The donor taps Yes. The system searches for the nearest available rider to the donor (the same widening-circle search) | Nothing |
| 2 | The first rider to accept gets the trip (the same "first one wins" lock as donors) | Nothing |
| 3 | The donor sees the rider's name, photo, bike number and arrival time on a live map | Nothing |
| 4 | Pickup: the donor tells the rider a 4-digit PIN from the app | Say 4 digits |
| 5 | Live trip. Our team watches it, and the family sees "Donor on the way, 12 min" | Ride |
| 6 | Drop-off at the blood bank counter. The bank is told "arriving now" | Walk in |
| 7 | The rider waits about an hour, or a return rider is booked automatically when staff mark the result | Nothing |
| 8 | Ride home, same PIN, trip closed, thumbs up or down | 1 tap |

**What else can happen:**
- **No rider in 5 minutes:** our team books a car (Pathao or Uber) and pays for it.
- **The donor prefers their own way:** the fare is paid back to bKash automatically, with no receipts.
- **Money:** the fare is fixed by distance and paid by the family when the request is approved. It goes to the rider. A community fund or sponsor covers families who can't pay. The donor never touches money.

**Safety:**
- Riders only see the donor's number strictly during pickup (`en_route` before pickup is confirmed) so they can call hands-free instead of texting on a motorbike; it is hidden automatically once picked up. Riders never see health information.
- If a trip stops for 5 minutes or leaves the route, our team calls.
- One serious report pauses the rider.
- A rider has one active trip at a time.

## Apps

| Who | Where | Why |
|---|---|---|
| Donor | **Native Android app** (Kotlin + Jetpack Compose) - built | Loud, reliable alerts. A browser tab is easy to ignore |
| Rider | **Native Android app** - built | Accept trips, checklist, codes, rest timer |
| Family | Website (from the QR poster) | No install in an emergency |
| Hospital staff | Website on the desk computer | Approve requests, enter codes, mark results |
| BloodRide team | Website (`/admin`) | Overdue approvals, live trips, hospitals and staff, blocked numbers |

Donor app screens:
- **Home:** Available / Paused, the next date they can donate, lives helped
- **Alert:** full screen
- **On the way:** rider on the map, code, masked call, "I can't come anymore"
- **After:** certificate, letter, thank-you, check-in
- **Me:** communities, history, settings (quiet hours, how far, Bangla or English)

## Decisions that are final

| Decision | Why |
|---|---|
| The donor only gives blood; everything else is on us | The whole point of BloodRide |
| Hospital staff approve every request before any donor is alerted | Stops fake requests and brokers |
| If staff are late, our team is alerted; never auto-approve | No family is stuck, and fake slips still can't get through |
| Donor numbers are never shown to families; vetted assigned riders get a pickup-only call button (auto-hidden after pickup) | Families stay masked; riders can call safely instead of texting while riding |
| Health: store the result only, never the answers | A leak can't expose anyone's disease |
| Rides both ways are core, not "later" | Getting there is the donor's biggest problem |
| The donor never pays; the family pays the rider's fare | Blood is free; the rider is paid for the trip |
| Donors are men only | Team decision (anaemia risk). It also means riders are men only |
| 90-day rest after every donation | Medical rule, enforced by the database |
| Families never need an account | They're in a hurry |

## Built so far

Every line below works in a browser and is covered by a test or by `scripts/phase1_flow.sh`.

- Request with a slip photo, aimed at a circle with a family code
- Staff approval, the overdue fallback, and round 0 to the circle before the distance rounds
- Donor accept with a race lock, and a health gate that lives inside the database
- Health questionnaire driven by a table: verdict only, answers never stored
- Circles with proven membership, invite codes, a referral row per invite, and a leader console
- Masked messages between family and donor, closed with the request
- Fare quote from the published rate, rider dispatch with a race lock, rider checklist
- Three codes: pickup, arrival at the counter, drop-off
- Staff counter: confirm arrival, then Donated / Not today / Cannot accept
- The 20-minute rest, enforced by the database, then the way home with its own fare
- Certificate, attendance letter, next-day check-in
- Ops desk: late approvals, trips with no rider, stalled trips, unwell donors, blocked numbers, and a car fallback
- The five reports, and index evidence in `docs/evidence/`
- Donor page is installable from the browser, alerts open full screen
- A native Android donor app and a native Android rider app, two installs from one codebase
- Full `pytest` suite (`bash scripts/test.sh`) across numbered migrations (`0001`-`0018`), `contract_check.sh`, `web_check.sh`, `realtime_check.py`, and an end-to-end walk from request to certificate (`scripts/phase1_flow.sh`)
- Phone OTP verification (sandbox, SSL Wireless, BulkSMSBD), password rotation, `429` rate limiting, security headers, and 5 MB upload validation
- Pure Tonal Sora design system across web and Android, MapLibre GL vector maps (OpenFreeMap with Esri fallback), and bilingual `বাংলা / EN` UI parity
- 60-second advisory-locked escalation worker (`app/escalation.py`), Web Push (VAPID + service worker), and Dev Sandbox (404 in production)
- Minimal 1-hospital / 1-donor / 1-rider pilot mode (`seed_pilot.sh`, `pilot_up.sh`, `PILOT_RUNBOOK.md`)
- Production Docker + Caddy single-origin TLS + Tesseract 5.5.0 stack (`docker-compose.prod.yml`, `Caddyfile`, `scram-sha-256` Postgres, HTTPS-by-default Android release config)

## Where things are

| You want | Look at |
|---|---|
| The code, how to run it, demo accounts | [`bloodride/`](bloodride/) and its README |
| The phase 1 build order, slice by slice, with acceptance checks | [`PLAN_PHASE1.md`](PLAN_PHASE1.md) |
| Course files: submitted proposals, ER diagram, backlog | [`course/`](course/) |
