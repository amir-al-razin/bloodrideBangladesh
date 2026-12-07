"use client";

import { useState } from "react";
import Link from "next/link";

type ActorId = "all" | "family" | "staff" | "donor" | "rider" | "ops";

interface Actor {
  id: ActorId;
  label: string;
  dotClass?: string;
}

interface SplitOption {
  title: string;
  detail: string;
  tone?: "primary" | "alt";
}

interface Stage {
  id: string;
  num: number;
  shortTitle: string;
  title: string;
  actors: Exclude<ActorId, "all">[];
  steps: string[];
  split?: [SplitOption, SplitOption];
  fallback?: {
    trigger: string;
    title: string;
    detail: string;
    actors: Exclude<ActorId, "all">[];
  };
  nextCaption?: string;
  outcome: string;
  screenHref: string;
  screenLabel: string;
}

const ACTORS: Actor[] = [
  { id: "all", label: "Everyone (full flow)" },
  { id: "family", label: "Family", dotClass: "c-family" },
  { id: "staff", label: "Hospital Staff", dotClass: "c-staff" },
  { id: "donor", label: "Donor", dotClass: "c-donor" },
  { id: "rider", label: "Rider", dotClass: "c-rider" },
  { id: "ops", label: "Ops Desk", dotClass: "c-ops" },
];

const ACTOR_META: Record<Exclude<ActorId, "all">, { label: string; dotClass: string }> = {
  family: { label: "Family", dotClass: "c-family" },
  staff: { label: "Hospital Staff", dotClass: "c-staff" },
  donor: { label: "Donor", dotClass: "c-donor" },
  rider: { label: "Rider", dotClass: "c-rider" },
  ops: { label: "Ops Desk", dotClass: "c-ops" },
};

const STAGES: Stage[] = [
  {
    id: "stage-1",
    num: 1,
    shortTitle: "1. Request",
    title: "Family submits blood request",
    actors: ["family"],
    steps: [
      "Family scans the hospital QR poster (hospital pre-filled) - no account or login is needed.",
      "Picks the blood group, number of bags, urgency level, and optional campus or blood-club community (no code needed).",
      "Takes a photo of the doctor's blood slip and submits.",
      "Receives a private live tracking link showing status right away (messaging stays hidden until a donor accepts).",
    ],
    fallback: {
      trigger: "Before staff even look",
      title: "Automatic slip safety checks",
      detail:
        "The system flags reused or near-duplicate slip photos, checks whether the doctor is on the known medical registry, and warns if the same doctor and date were already submitted.",
      actors: ["staff"],
    },
    nextCaption: "Sent to hospital blood bank queue",
    outcome: "Request enters pending verification",
    screenHref: "/request",
    screenLabel: "Open Request screen",
  },
  {
    id: "stage-2",
    num: 2,
    shortTitle: "2. Verify",
    title: "Hospital staff verify the slip",
    actors: ["staff"],
    steps: [
      "Blood bank staff inspect the doctor's slip photo alongside the automatic safety flags.",
      "A human at the hospital always makes the final Approve or Reject decision - never auto-approved.",
      "Once approved, donor matching starts immediately.",
    ],
    split: [
      {
        title: "Approved",
        detail: "Request goes live and alerts start reaching eligible donors near the hospital.",
        tone: "primary",
      },
      {
        title: "Rejected",
        detail: "Family sees the reason immediately on their tracking link and can submit a corrected slip.",
        tone: "alt",
      },
    ],
    fallback: {
      trigger: "If staff do not respond in time",
      title: "Overdue approval alert & auto-expiry",
      detail:
        "After 5 min (emergency), 15 min (urgent), or 60 min (scheduled), Ops Desk is alerted to call the blood bank. Requests that remain unfilled past needed time + 2 hours expire cleanly.",
      actors: ["ops"],
    },
    nextCaption: "Approved request triggers donor search",
    outcome: "Verified medical need",
    screenHref: "/staff",
    screenLabel: "Open Hospital Staff screen",
  },
  {
    id: "stage-3",
    num: 3,
    shortTitle: "3. Match",
    title: "Smart donor matching in widening rings",
    actors: ["donor"],
    steps: [
      "Round 0 alerts members of the campus or blood-club community the family selected first - no gatekeeper needed.",
      "Every 5 minutes, the search widens outward: 5 km -> 10 km -> 20 km -> 35 km from the hospital.",
      "Uses each donor's fresh location (if shared within the last 6 hours) or falls back to their home area.",
      "Automatically skips anyone in their 90-day rest period, ineligible, over their weekly alert limit, on another active mission, or in quiet hours (bypassed only for emergencies).",
      "Alerts reach donors simultaneously via the Donor App, web notification, and Telegram.",
    ],
    fallback: {
      trigger: "Privacy & anti-fatigue guard",
      title: "Protected donor inbox",
      detail:
        "Donors never see raw medical details, and their health answers are never stored - only a simple Yes/No eligibility flag is checked.",
      actors: ["donor"],
    },
    nextCaption: "Eligible donors receive alert",
    outcome: "Right donors alerted without spam",
    screenHref: "/donor",
    screenLabel: "Open Donor screen",
  },
  {
    id: "stage-4",
    num: 4,
    shortTitle: "4. Accept",
    title: "Donor accepts, backups queue, travel mode chosen",
    actors: ["donor", "family"],
    steps: [
      "Donor answers two quick health readiness checks before tapping Yes.",
      "The first donor to accept locks the slot (no double-booking); extra volunteers join the Backup List.",
      "The family's masked message box, Ops call relay, and safety report options unlock on their tracking link.",
      "Donor chooses how to reach the hospital based on distance.",
    ],
    split: [
      {
        title: "Going themselves (default within 3 km)",
        detail:
          "Donor heads straight to the blood bank and immediately receives their 4-digit counter arrival code. No rider or fare needed.",
        tone: "primary",
      },
      {
        title: "Escorted two-way ride (farther or preferred)",
        detail:
          "Donor shares a pickup pin for the ride and consents to share their phone number only with the assigned rider during pickup.",
        tone: "alt",
      },
    ],
    fallback: {
      trigger: "If the accepted donor cancels",
      title: "Instant backup promotion",
      detail:
        "The earliest eligible person on the Backup List is automatically promoted to primary donor (and notified). If no backup is waiting, the search reopens right away.",
      actors: ["donor", "rider"],
    },
    nextCaption: "If escorted ride is needed",
    outcome: "Confirmed donor + safety backup",
    screenHref: "/donor",
    screenLabel: "Open Donor screen",
  },
  {
    id: "stage-5",
    num: 5,
    shortTitle: "5. Pickup & Fare",
    title: "Vetted rider picks up donor & family settles ride fare",
    actors: ["rider", "donor", "family"],
    steps: [
      "On-duty student riders see open pickups sorted nearest donor first (area and distance only - no name, address, or phone before accepting).",
      "After accepting, the rider sees the donor's pickup pin and a one-tap Call button to coordinate pickup.",
      "Rider completes the safety checklist (spare helmet + charged phone), enters the donor's 4-digit pickup code, and live location streams to family, donor, and Ops.",
      "Blood is always free. Family pays only the fixed published ride fare (bKash, card, or Nagad) - or a Campus Charity Fund covers it.",
    ],
    fallback: {
      trigger: "If no rider accepts within 5 minutes",
      title: "Ops books & pays for a car",
      detail:
        "Ops Desk is alerted immediately to dispatch a car so the donor is never left waiting. Also, the moment pickup is confirmed, the donor's pickup pin and Call button automatically disappear from the rider's screen.",
      actors: ["ops", "rider"],
    },
    nextCaption: "Donor arrives at hospital blood bank",
    outcome: "Safe arrival at hospital counter",
    screenHref: "/rider",
    screenLabel: "Open Rider screen",
  },
  {
    id: "stage-6",
    num: 6,
    shortTitle: "6. Counter & Rest",
    title: "Hospital counter handover & 20-minute medical rest",
    actors: ["staff", "donor"],
    steps: [
      "Hospital staff enter the donor's 4-digit arrival code to confirm the donor is at the counter.",
      "After screening and donation, staff tap one of three buttons - no disease or medical reason is ever typed.",
      "If donated, the donor's next eligible date moves forward by 90 days automatically and a mandatory 20-minute rest timer starts at the counter.",
    ],
    split: [
      {
        title: "Donated",
        detail:
          "Recorded cleanly, 90-day rest applied, 20-minute refreshment rest begins before the return ride unlocks.",
        tone: "primary",
      },
      {
        title: "Not today / Cannot accept",
        detail:
          "Closed without recording any medical diagnosis; donor's arrival code clears automatically and return ride (if escorted) unlocks.",
        tone: "alt",
      },
    ],
    fallback: {
      trigger: "If a counter check-in is forgotten",
      title: "Stale counter sweep",
      detail:
        "Open counter handovers that sit untouched too long are flagged for hospital staff and Ops so no donor stays stuck in an active mission.",
      actors: ["staff", "ops"],
    },
    nextCaption: "After 20-minute rest timer finishes",
    outcome: "Safe donation & protected recovery",
    screenHref: "/staff",
    screenLabel: "Open Hospital Staff screen",
  },
  {
    id: "stage-7",
    num: 7,
    shortTitle: "7. Return & Proof",
    title: "Return ride home, certificate & next-day check-in",
    actors: ["rider", "donor", "ops"],
    steps: [
      "Once the 20-minute rest ends, the return ride unlocks and the rider takes the donor safely back.",
      "Donor shares the 4-digit drop-off code to close the trip and log the rider's payout.",
      "Donor gets a printable one-page Certificate of Donation and Attendance Letter.",
      "Next day, the donor gets a simple 'How are you feeling?' check-in.",
    ],
    fallback: {
      trigger: "If donor replies 'Unwell'",
      title: "Immediate human follow-up",
      detail:
        "Only an 'Unwell' reply raises an alert on the Ops Desk so a coordinator can call the donor personally and check on them.",
      actors: ["ops", "donor"],
    },
    outcome: "Mission closed safely",
    screenHref: "/donor",
    screenLabel: "Open Donor screen",
  },
];

export default function FlowDiagram() {
  const [selectedActor, setSelectedActor] = useState<ActorId>("all");

  const stageMatches = (stage: Stage) => {
    if (selectedActor === "all") return true;
    if (stage.actors.includes(selectedActor)) return true;
    if (stage.fallback && stage.fallback.actors.includes(selectedActor)) return true;
    return false;
  };

  const scrollToStage = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  return (
    <main className="container flow-page">
      <div className="flow-header">
        <div className="label">System overview · Plain-English flow</div>
        <h1>How BloodRide BD works from start to finish</h1>
        <p className="lead">
          Every stage, decision, and safety net in one place. Pick a person below to trace their exact path through the
          system, or click any step in the map to jump straight to it.
        </p>
      </div>

      {/* Role / Actor filter */}
      <div className="actor-bar" role="region" aria-label="Highlight by person">
        <span className="actor-bar-label">Trace person:</span>
        {ACTORS.map((actor) => (
          <button
            key={actor.id}
            type="button"
            className={`actor-btn ${selectedActor === actor.id ? "active" : ""}`}
            onClick={() => setSelectedActor(actor.id)}
          >
            {actor.dotClass ? <span className={`actor-dot ${actor.dotClass}`} /> : null}
            {actor.label}
          </button>
        ))}
      </div>

      {/* Single-glance SVG diagram */}
      <section className="overview-card" aria-label="End-to-end visual flow diagram">
        <div className="overview-head">
          <h2>End-to-end flow map</h2>
          <span className="small">Click any box to jump to its details below</span>
        </div>
        <div className="overview-scroll">
          <svg
            viewBox="0 0 980 265"
            className="overview-svg"
            role="img"
            aria-label="Seven-stage BloodRide system flow diagram with fallbacks and oversight"
          >
            <defs>
              <marker id="arrow-dark" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 1 L 9 5 L 0 9 z" fill="#09090b" />
              </marker>
              <marker id="arrow-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 1 L 9 5 L 0 9 z" fill="#b45309" />
              </marker>
              <marker id="arrow-green" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 1 L 9 5 L 0 9 z" fill="#15803d" />
              </marker>
            </defs>

            {/* Row 1: 7 main stages connected left to right */}
            {STAGES.map((stage, idx) => {
              const x = 14 + idx * 138;
              const y = 26;
              const w = 118;
              const h = 84;
              const active = stageMatches(stage);
              return (
                <g
                  key={stage.id}
                  className={`svg-node ${active ? "" : "dimmed"}`}
                  onClick={() => scrollToStage(stage.id)}
                >
                  <rect
                    className="node-box"
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    rx="10"
                    fill="#ffffff"
                    stroke="#09090b"
                    strokeWidth="2"
                  />
                  {/* Crimson top bar */}
                  <rect x={x} y={y} width={w} height="7" rx="3" fill="#be123c" />
                  <text x={x + 10} y={y + 28} fontSize="11" fontWeight="800" fill="#be123c">
                    STEP {stage.num}
                  </text>
                  <text x={x + 10} y={y + 47} fontSize="13" fontWeight="800" fill="#09090b">
                    {stage.shortTitle.replace(/^\d+\.\s*/, "")}
                  </text>
                  <text x={x + 10} y={y + 68} fontSize="10" fontWeight="600" fill="#71717a">
                    {stage.actors.map((a) => ACTOR_META[a].label.split(" ")[0]).join(" · ")}
                  </text>

                  {/* Arrow to next stage */}
                  {idx < STAGES.length - 1 ? (
                    <line
                      x1={x + w}
                      y1={y + h / 2}
                      x2={x + 136}
                      y2={y + h / 2}
                      stroke="#09090b"
                      strokeWidth="2"
                      markerEnd="url(#arrow-dark)"
                    />
                  ) : null}
                </g>
              );
            })}

            {/* Self-travel shortcut arc from Step 4 directly to Step 6 */}
            <path
              d="M 487 110 C 487 150, 763 150, 763 114"
              fill="none"
              stroke="#15803d"
              strokeWidth="2"
              strokeDasharray="5 4"
              markerEnd="url(#arrow-green)"
            />
            <rect x="558" y="132" width="138" height="22" rx="11" fill="#f0fdf4" stroke="#86efac" strokeWidth="1.2" />
            <text x="627" y="147" textAnchor="middle" fontSize="10" fontWeight="800" fill="#15803d">
              Within 3 km: self-travel
            </text>

            {/* Oversight & Safety Net bar across the bottom */}
            <g className={selectedActor === "all" || selectedActor === "ops" ? "" : "svg-node dimmed"}>
              <rect
                x="14"
                y="186"
                width="640"
                height="62"
                rx="10"
                fill="#fffbeb"
                stroke="#b45309"
                strokeWidth="2"
                strokeDasharray="6 4"
              />
              <text x="30" y="210" fontSize="11" fontWeight="900" fill="#b45309">
                OPS DESK SAFETY NET (WATCHING EVERY STEP)
              </text>
              <text x="30" y="232" fontSize="11.5" fontWeight="600" fill="#27272a">
                Late approvals · Auto-backup on cancel · Car if no rider in 5 min · Unwell follow-up · Call relays
              </text>
            </g>

            {/* Arrows from key stages down to Ops bar */}
            <line x1="211" y1="110" x2="211" y2="182" stroke="#b45309" strokeWidth="1.5" strokeDasharray="4 3" markerEnd="url(#arrow-amber)" />
            <line x1="625" y1="110" x2="625" y2="182" stroke="#b45309" strokeWidth="1.5" strokeDasharray="4 3" markerEnd="url(#arrow-amber)" />

            {/* Self-Serve Communities & Charity Fund box on bottom right */}
            <g className={selectedActor === "all" || selectedActor === "donor" || selectedActor === "family" ? "" : "svg-node dimmed"}>
              <rect
                x="674"
                y="186"
                width="292"
                height="62"
                rx="10"
                fill="#f4f4f5"
                stroke="#09090b"
                strokeWidth="2"
              />
              <text x="690" y="210" fontSize="11" fontWeight="900" fill="#09090b">
                COMMUNITIES &amp; CHARITY FUNDS
              </text>
              <text x="690" y="232" fontSize="11" fontWeight="600" fill="#27272a">
                Self-serve clubs · Peer invites · Sponsored rides
              </text>
            </g>
          </svg>
        </div>
      </section>

      {/* Detailed Stage-by-Stage Spine */}
      <section className="flow-spine" aria-label="Step by step logical flow">
        {STAGES.map((stage, idx) => {
          const active = stageMatches(stage);
          return (
            <div key={stage.id} id={stage.id} className={`stage-wrap ${active ? "" : "dimmed"}`}>
              <div className={`stage-row ${stage.fallback ? "" : "no-fallback"}`}>
                {/* Main Stage Card */}
                <article className="stage-main">
                  <div className="stage-top">
                    <div className="stage-title-group">
                      <span className="stage-num">{stage.num}</span>
                      <h2>{stage.title}</h2>
                    </div>
                    <div className="stage-actors">
                      {stage.actors.map((actorId) => (
                        <span key={actorId} className="actor-pill">
                          <span className={`actor-dot ${ACTOR_META[actorId].dotClass}`} />
                          {ACTOR_META[actorId].label}
                        </span>
                      ))}
                    </div>
                  </div>

                  <ul className="stage-steps">
                    {stage.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ul>

                  {stage.split ? (
                    <div className="stage-split">
                      {stage.split.map((opt) => (
                        <div key={opt.title} className={`split-box ${opt.tone ?? ""}`}>
                          <b>{opt.title}</b>
                          <p>{opt.detail}</p>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <div className="stage-foot">
                    <span className="small">
                      <strong>Result:</strong> {stage.outcome}
                    </span>
                    <Link href={stage.screenHref} className="stage-link">
                      {stage.screenLabel} &rarr;
                    </Link>
                  </div>
                </article>

                {/* Branch arrow + Fallback Card */}
                {stage.fallback ? (
                  <>
                    <div className="branch-arrow" aria-hidden="true">
                      <svg width="36" height="24" viewBox="0 0 36 24">
                        <line x1="2" y1="12" x2="28" y2="12" stroke="#b45309" strokeWidth="2" strokeDasharray="4 3" />
                        <path d="M 24 6 L 34 12 L 24 18" fill="none" stroke="#b45309" strokeWidth="2" />
                      </svg>
                    </div>
                    <div className="branch-arrow-mobile" aria-hidden="true">
                      &darr; Safety net branch
                    </div>
                    <aside className="stage-fallback">
                      <span className="fallback-label">{stage.fallback.trigger}</span>
                      <h3>{stage.fallback.title}</h3>
                      <p>{stage.fallback.detail}</p>
                    </aside>
                  </>
                ) : null}
              </div>

              {/* Downward flow arrow to next stage */}
              {idx < STAGES.length - 1 ? (
                <div className="stage-connector" aria-hidden="true">
                  <div className="stage-connector-line">
                    <svg width="20" height="22" viewBox="0 0 20 22">
                      <line x1="10" y1="0" x2="10" y2="15" stroke="#09090b" strokeWidth="2" />
                      <path d="M 5 12 L 10 20 L 15 12" fill="none" stroke="#09090b" strokeWidth="2" />
                    </svg>
                    {stage.nextCaption ? (
                      <span className="stage-connector-caption">{stage.nextCaption}</span>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </section>

      {/* Parallel Oversight & Community Layer */}
      <section className="oversight-section" aria-label="Oversight and community layer">
        <div className="label">Running alongside every mission</div>
        <h2>Oversight &amp; self-serve communities</h2>
        <div className="oversight-grid">
          <div className={`oversight-card ${selectedActor === "all" || selectedActor === "ops" ? "" : "dimmed"}`}>
            <div className="stage-top">
              <h3>Ops Desk (Human safety net)</h3>
              <span className="actor-pill">
                <span className="actor-dot c-ops" />
                Ops Desk
              </span>
            </div>
            <ul className="stage-steps">
              <li>Watches one attention queue: late hospital approvals, trips waiting for a rider, stalled trips, unwell donors, and family call relays.</li>
              <li>Sees live positions of active missions on a single Dhaka map.</li>
              <li>Handles safety reports: two independent reports automatically block an account pending review.</li>
              <li>Tracks five plain-English operational reports (response times, completion rate, rider coverage, donor retention, charity balance).</li>
            </ul>
            <div className="stage-foot">
              <span className="small">Always ready when automation needs a human call</span>
              <Link href="/ops" className="stage-link">
                Open Ops Desk &rarr;
              </Link>
            </div>
          </div>

          <div
            className={`oversight-card ${
              selectedActor === "all" || selectedActor === "family" || selectedActor === "donor"
                ? ""
                : "dimmed"
            }`}
          >
            <div className="stage-top">
              <h3>Self-Serve Communities &amp; Campus Charity Funds</h3>
              <div className="stage-actors">
                <span className="actor-pill">
                  <span className="actor-dot c-donor" />
                  Donor
                </span>
                <span className="actor-pill">
                  <span className="actor-dot c-family" />
                  Family
                </span>
              </div>
            </div>
            <ul className="stage-steps">
              <li>Donors join their university, office, or blood club (such as IUT, Badhan, Sandhani) directly - no extra approval layer or leader needed.</li>
              <li>Any donor can share their personal referral link from the app to invite friends straight into their community.</li>
              <li>When a family selects a community on the request form, those members are alerted first in Round 0 before widening to the general public.</li>
              <li>Campus charity funds sponsor free rides for families who cannot afford the fixed ride fare.</li>
            </ul>
            <div className="stage-foot">
              <span className="small">Pure peer-to-peer community with zero gatekeepers</span>
              <Link href="/donor" className="stage-link">
                Open Donor community &rarr;
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Privacy & System Guarantees */}
      <section className="rules-section" aria-label="Core guarantees and privacy rules">
        <div className="label">Built-in rules</div>
        <h2>What is guaranteed at every step</h2>
        <div className="rules-grid">
          <div className="rule-card">
            <h3>Blood is always free</h3>
            <p>
              Donors are never paid and blood is never sold. The only fee is the fixed published bike fare for escorted
              rides, which a campus charity fund can cover.
            </p>
          </div>
          <div className="rule-card">
            <h3>Families never see phone numbers</h3>
            <p>
              Families and donors coordinate through masked chat or an Ops call relay, protecting donors from harassment
              or future spam calls.
            </p>
          </div>
          <div className="rule-card">
            <h3>Pickup-only rider contact</h3>
            <p>
              Only the assigned vetted rider sees the donor&apos;s pickup pin and Call button, and both vanish the moment
              pickup is confirmed with the 4-digit code.
            </p>
          </div>
          <div className="rule-card">
            <h3>No medical records stored</h3>
            <p>
              Health readiness answers are checked once and discarded. At the hospital counter, staff tap a simple status
              button without ever typing a diagnosis.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
