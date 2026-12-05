This is the message to paste into the lab group. Instructions only.

---

**BloodRide, division of work. Read this whole message before you open a terminal.**

The repository is `github.com/amir-al-razin/bloodrideBangladesh`. Everything below happens there.

**Start with `docs/START_HERE.md`** if the setup commands below give you trouble. Otherwise, two files to read first, in this order. `AGENTS.md` at the top of the repository, then
`docs/TEAM.md`. They say what the system is, what we never do, how to run it and who owns each file. Your
AI assistant reads them too, and they win over anything either of you decides in chat.

**Setup, once.** Two ways, pick one. If you just want to see it and press buttons, use Docker. If you are
going to change the code, use the second, because it reloads as you edit.

```bash
git clone git@github.com:amir-al-razin/bloodrideBangladesh.git
cd bloodrideBangladesh                      # the repository root: it contains README.md and bloodride/
```
Then either, from that folder:

```bash
cd bloodride && MIGRATE_SEED=1 docker compose up --build -d    # about three minutes the first time
```
or:

```bash
cd bloodride && ./run.sh
```

Both end at `http://localhost:3000`. If `cd bloodride` says "No such file or directory", you are not in the
repository root: `pwd`, and clone again if needed. Demo logins are in `AGENTS.md`.

**Before you start work each day.** `git pull`, then `bash scripts/reset.sh`.

**One rule that decides everything else.** Each of you owns some files and nothing else. The list is in
`docs/packages.json`, under your package number. If your change needs a file outside your package, ask
the owner of that file in this group. Do not edit it and apologise later.

**SQL.** Any change to the database is a new file in `bloodride/db/migrations/`, named
`0002_something.sql`. You do not edit the existing database files. The check in `scripts/check_migrations.py`
will stop you if you try, and that is on purpose.

**The floor and the bar.** The checks below are the floor. They prove the code did not break anything.
They do not prove the work is good, and your agent can satisfy them for you. The bar is the judgement
section under your name: watching a real person use it, deciding a policy, defending a number. Your agent
cannot watch a person, cannot decide what a donor should feel, and cannot take responsibility for either.
That is the part I will ask you about in the viva, and the part that decides whether this project is
better than a working demo.

**The floor, before you open a pull request.** Run:

```
bash scripts/preflight.sh <your package number> --full
```

If the last line says `PREFLIGHT PASSED`, you are done with the work. Open a pull request (a request for
me to add your branch to the main copy) and paste that line into the description. If it says FAILED,
fix the cause. Never delete a test or skip a check to get past it. If you fail twice and do not know why,
stop and put it in the group.

Do not merge your own work. I merge.

---

**Saa'd - the donor side, package 4**

What it is: everything a blood donor touches. The Android app, the email-free page, the alert screen, the
health questions, the limits, and the certificate after donating.

What to do first, in this order:
1. Read `bloodride/mobile/README.md`, then `backend/app/routes/alerts.py`, then `frontend/app/donor/`.
2. Ask the two health questions before every yes, not only at sign-up. Today they are asked once.
3. Move quiet hours and travel distance to the first screen. Right now they are behind a link called
   "change how often we may ask", which nobody finds.
4. A donor who paused alerts should still see the requests they already answered.
5. On the alert page, say which circle the request came from, for example "someone from your IUT circle".

The features you are responsible for: alerts inside the donor's own limits, the health gate, the journey
shown as steps, the message thread, the certificate, and that a donor's phone number never leaves the
server. That last one is not negotiable and a check will fail if you break it.

Your judgement, not a checklist:
1. Sit with one real person who has never seen this, a friend from another department is fine, and watch
   them sign up and answer an alert. Do not help. Write down the three moments they hesitated. If you
   cannot name three, you were not watching closely enough.
2. Decide, in three sentences: a donor says yes, then the request fills without them. What do they see,
   and does it leave them glad they said yes? You own that answer, not the agent.
3. Read your alert text out loud, as if a stranger sent it to you at eleven at night. If you would ignore
   it, rewrite it before you close the ticket.

The floor: the app runs on your phone or the emulator, `scripts/preflight.sh 4 --full` passes, and you
opened the page and read it.

---

**Abir - the rider side, package 3**

What it is: everything a rider touches. The Android app, taking a trip, the two codes, the rest countdown,
the ride home, and the dot on the map that the family watches.

What to do first, in this order:
1. Read `backend/app/routes/rider.py`, then `mobile/.../ui/RiderApp.kt`.
2. The in-app map has never been seen drawing on a real device. Open a trip with a live position, take a
   screenshot, and put it in `docs/evidence/`. This is the first thing to do because it is the only part
   we have never looked at.
3. When a donor cancels while the rider is on the way, tell the rider immediately. Today they find out on
   the next poll, up to fifteen seconds later.
4. If location permission is refused, say what the rider loses and offer to ask again from the trip screen.
5. Show both legs' fares on the trip, and what the rider has earned this week.

The features you are responsible for: one trip at a time, the checklist before a donor gets on, the pickup
code, the arrival at the counter, twenty minutes of rest, the way home, the drop-off code, and the
position the family sees. No rider ever sees a donor's phone number.

Your judgement, not a checklist:
1. Take one real trip on the app, on a bike, in traffic, between two places you actually go. Write down
   what the app failed to tell you while you were riding. That list is the work.
2. Answer this honestly in the pull request: would you let a first-year student ride for this service with
   only what the screen shows them? If the answer is no, name the two most dangerous gaps, not all of them.
3. Decide the dispute rule: the rider says the drop-off was further than the quoted fare. What does the app
   do, and who decides? That is a policy answer. Code follows the decision, not the other way round.

The floor: a full trip on the app, `scripts/preflight.sh 3 --full` passes, and a screenshot of the map in
the repository.

---

**Farhan - the hospital side and the family/ops side, packages 2 and 5**

You have two surfaces because we are one person short for two days. Mostafa takes the second one when he
is back, and you keep the first. Do not pause either of them.

What it is: package 2 is what a blood bank does, approving a slip and running the counter. Package 5 is
what a patient's family sees, plus the board our team watches.

What to do first, in this order:
1. Read `backend/app/routes/staff.py`, then `frontend/app/staff/`, then `backend/app/routes/track.py`.
2. Package 2: mark requests on the queue that arrived since the staff last looked.
3. Package 2: the arrival code should disappear when the trip closes instead of sitting there.
4. Package 5: put one line under each of the five reports saying what to do with that number.
5. Package 5: let the team add and remove the "on call" phone numbers. They are read only today.

The features you are responsible for: approving or rejecting a slip, confirming a donor's arrival, the
three outcome buttons, the family's tracking page with its map and message thread, asking us for a phone
call, reporting misuse, the ops board, and the five reports.

Your judgement, not a checklist:
1. Sit with a real blood bank person, or a lab instructor willing to play one, and let them run the counter
   without any instruction from you. Write down every question they asked. Each question is a missing word
   on a screen.
2. Show the family tracking page to someone whose relative has been in hospital. Ask whether they would
   understand it in a hurry. Quote their words in the pull request, not your summary of their words.
3. Decide two policies and write them down: how long a family's tracking link keeps working after the
   request closes, and what the donor is told after staff press "Cannot accept". Defend both numbers and
   both sentences.

The floor: `scripts/preflight.sh 2 --full` passes, and you looked at both desks in the browser.

---

**Ayman - finding the flaws, package 6**

You are not here to run the tests other people wrote. You are here to break the app on purpose, and then
make sure it cannot break that way again.

What to do first, in this order:
1. Read `bloodride/scripts/phase1_flow.sh` and `bloodride/scripts/web_check.sh`. Run both.
2. Break these on purpose, one at a time, and write down what you saw: cancel a trip while the rider is on
   the way; leave an alert unanswered until it expires; use a pickup code twice; accept a request somebody
   else already filled; open a tracking link after the request closed; refuse the location permission;
   put the phone in flight mode in the middle of a trip.
3. For each thing that breaks badly, add the line to one of those two scripts that would have caught it.
4. Keep `docs/BUGS.md` up to date. One line per bug: what breaks, how to see it, who owns it.

What you are responsible for: `scripts/`, `backend/tests/conftest.py`, `docs/BUGS.md`, and the honesty of
our five open bugs. You tell the group what is broken before the lab instructor does.

Your judgement, not a checklist:
1. Find three failures that our checks could not catch, and explain for each why the check was blind. A
   test that passes for the wrong reason is worth more of your time than a bug that is already in BUGS.md.
2. Prove or disprove this sentence: there is a promise in `docs/DECISIONS.md` that the code breaks while
   every test stays green. Bring the proof or the reason it cannot happen.
3. Decide, and write it down, which three bugs would end the demo if they happened in front of the lab
   instructor. Those three get their checks first, before anything cosmetic.

The floor: you have broken it at least five times and each break now has a check.

---

**Amir - merging, package 1**

Not a build surface. Every pull request comes to me with a `PREFLIGHT PASSED` line, and I do three things
before merging:

1. Pull the branch, run `bash scripts/preflight.sh <their package> --full` myself. Never merge on a
   description.
2. For anything touching SQL, four questions: does it contradict `docs/DECISIONS.md`, is the rule in the
   database rather than in Python, is there a test that fails if the rule is deleted, and does it lock the
   row it must.
3. Open the screen they changed and read it.

I also own the frozen database files, the CI configuration, and the demo state on lab day.

My judgement, and this one is mine alone:
1. Decide, in writing, whether this is demoable to a doctor, using three criteria I invent and defend. Not
   "the tests pass", because that is not a judgement.
2. For every pull request, answer one question before merging: does this make a donor's day better, or only
   the code shorter? Merge on the first, ask for more on the second.
3. Keep one page, `docs/RELEASE.md`, that says exactly what I will do if the demo fails at minute two.

---

**What nobody does**

Show or store a donor's phone number anywhere. Type a reason next to a donation outcome. Pay a donor.
Approve a slip automatically. Merge without the preflight line. Edit somebody else's file.

If a task seems to need one of those, that is a conversation in this group, not a decision in your branch.
