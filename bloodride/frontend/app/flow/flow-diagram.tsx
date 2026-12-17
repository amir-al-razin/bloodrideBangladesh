"use client";

import { useState } from "react";
import Link from "next/link";
import { banglaNumber, useLang } from "@/lib/i18n";
import { BN_ACTORS, BN_ACTOR_META, BN_DB_RULES, BN_SCENARIOS, BN_STAGES } from "./flow-bn";

type ScenarioId = "shelf" | "live" | "thalassemia";
type ActorId = "all" | "family" | "staff" | "donor" | "rider" | "ops";

interface ScenarioMeta {
  id: ScenarioId;
  shortLabel: string;
  label: string;
  headline: string;
  summary: string;
  badges: { text: string; tone: "crimson" | "emerald" | "ochre" | "cobalt" }[];
  highlightedStages: number[];
  stageNotes: Partial<Record<number, string>>;
}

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
  svgTitle: string;
  shortTitle: string;
  title: string;
  actors: Exclude<ActorId, "all">[];
  steps: string[];
  split?: [SplitOption, SplitOption];
  fallback: {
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

interface DbRuleGroup {
  codes: string;
  title: string;
  detail: string;
  href: string;
  linkLabel: string;
  actors: Exclude<ActorId, "all">[];
}

const SCENARIOS: ScenarioMeta[] = [
  {
    id: "shelf",
    shortLabel: "A. Shelf + 24h",
    label: "Acute Emergency: Shelf Stock + 24h Replacement",
    headline: "Patient gets cross-matched blood immediately; replacement donor arrives within 24 hours",
    summary:
      "When United Medical College Hospital (UMCH) or a partner blood bank already holds matching RCC or Whole Blood on the shelf, Stage 2 issues Hospital Stock right away and opens a 24-hour replacement search across Stages 3-8.",
    badges: [
      { text: "Shelf issue in minutes", tone: "emerald" },
      { text: "24h replacement donor", tone: "crimson" },
      { text: "5m staff escalation SLA", tone: "ochre" },
    ],
    highlightedStages: [1, 2, 3, 6],
    stageNotes: {
      1: "Emergency slip uploaded with component (RCC / Whole Blood / FFP), OCR Emp. ID / BMDC / UHID, and optional verified Circle Code.",
      2: "Shelf-First check finds matching units in Hospital Stock. Staff issue blood to the ward immediately and convert the request into a 24h replacement wave.",
      3: "Replacement alerts run calmly inside quiet-hours and weekly caps rather than waking donors at 2 AM, while Ops tracks the 24h replenishment window.",
      6: "Replacement donor checks in with arrival_code at the counter to replenish the bank's shelf cleanly.",
    },
  },
  {
    id: "live",
    shortLabel: "B. Live 8-Stage Escort",
    label: "Live Donor Match + Escorted Two-Way Ride",
    headline: "Direct patient-to-donor match with vetted bike/CNG escort, geofenced codes, and 20m rest",
    summary:
      "When shelf stock is unavailable or platelets (Plt Apheresis) are needed fresh, all 8 stages run end-to-end: human slip check, widening rings, escorted pickup, counter handover, DB-enforced 20-minute rest, and return drop-off.",
    badges: [
      { text: "8-stage full escort", tone: "cobalt" },
      { text: "300m pickup / 350m drop-off geofence", tone: "crimson" },
      { text: "20m DB rest lock (BR030)", tone: "emerald" },
    ],
    highlightedStages: [1, 2, 3, 4, 5, 6, 7, 8],
    stageNotes: {
      2: "Blood bank staff confirm no shelf stock and trigger live donor matching immediately.",
      4: "Donor passes Dhaka 4-cause deferral screen, chooses escorted bike or safe CNG/car voucher, and backup donors queue automatically.",
      5: "Rider sees area/distance first, gets pre-pickup Call donor button after accept, verifies donor-only 4-digit pickup_code within 300 m.",
      6: "Counter arrival_code triggers Leg-1 payout_entry; staff record verdict-only outcome without typing any diagnosis.",
      7: "Family tracks cloaked 600 m offset route with first-name-only board and phone-filtered masked chat during the 20m recovery.",
      8: "Drop-off code unlocks Leg-2 payout_entry, generates A4 certificate + attendance letter, and queues next-day care check.",
    },
  },
  {
    id: "thalassemia",
    shortLabel: "C. Thalassemia Cohort",
    label: "Recurring Thalassemia Cohort",
    headline: "Scheduled UHID-linked transfusions matched to a steady verified circle cohort",
    summary:
      "Thalassemia families submit scheduled requisitions ahead of ward day. Verified Circle Codes prioritize a recurring campus or club cohort first, honoring 90-day male / 120-day female rest cycles and self-travel or charity-funded rides.",
    badges: [
      { text: "UHID + scheduled intake", tone: "cobalt" },
      { text: "Proven Circle Round 0", tone: "emerald" },
      { text: "90d M / 120d F rest lock", tone: "crimson" },
    ],
    highlightedStages: [1, 3, 4, 8],
    stageNotes: {
      1: "Scheduled request records UHID, RCC component, and verified Circle Invite Code for Round-0 cohort priority.",
      3: "Round 0 reaches verified circle members only; Ops and Circle Leaders handle tele-recruitment if cohort slots need filling.",
      4: "Donors within 3 km default to self-travel with instant arrival_code; farther donors use Campus Charity Fund sponsored rides.",
      8: "Attendance letters support student donors while next donation eligibility shifts forward cleanly (+90d male / +120d female).",
    },
  },
];

const ACTORS: Actor[] = [
  { id: "all", label: "Everyone" },
  { id: "family", label: "Family", dotClass: "c-family" },
  { id: "staff", label: "Hospital Staff", dotClass: "c-staff" },
  { id: "donor", label: "Donor", dotClass: "c-donor" },
  { id: "rider", label: "Rider", dotClass: "c-rider" },
  { id: "ops", label: "Ops & Leader", dotClass: "c-ops" },
];

const ACTOR_META: Record<Exclude<ActorId, "all">, { label: string; dotClass: string }> = {
  family: { label: "Family", dotClass: "c-family" },
  staff: { label: "Hospital / UMCH Staff", dotClass: "c-staff" },
  donor: { label: "Donor", dotClass: "c-donor" },
  rider: { label: "Rider", dotClass: "c-rider" },
  ops: { label: "Ops & Leader", dotClass: "c-ops" },
};

const STAGES: Stage[] = [
  {
    id: "stage-1",
    num: 1,
    svgTitle: "Intake & Triage",
    shortTitle: "Requisition Intake",
    title: "Requisition intake & automated triage",
    actors: ["family"],
    steps: [
      "Family scans the hospital QR poster (such as United Medical College Hospital) with no login required.",
      "Selects blood group and component (Whole Blood, RCC, Plt Apheresis, or FFP) and uploads the UMCH-style doctor's slip photo.",
      "Automated checks run SHA-256 exact hash + 64-bit dHash perceptual duplicate detection (<= 8 Hamming bits) and OCR extraction for Emp. ID, BMDC, and UHID.",
      "Round 0 requires a verified community Circle Invite Code; unverified circle claims are blocked and route straight to widening distance rings.",
      "Zero-PII standby ping confirms intake immediately while keeping messaging locked until a donor accepts.",
    ],
    fallback: {
      trigger: "Automated gate before staff review",
      title: "Slip safety & dedup flags",
      detail:
        "verify_slip_automated flags near-duplicate images, unrecognized BMDC registrations, and duplicate hospital + doctor + date + blood-group submissions for staff inspection.",
      actors: ["staff"],
    },
    nextCaption: "Queued for human verification",
    outcome: "Tamper-checked request enters hospital queue",
    screenHref: "/request",
    screenLabel: "Open Request screen",
  },
  {
    id: "stage-2",
    num: 2,
    svgTitle: "Verify & Shelf",
    shortTitle: "Verify & Shelf Check",
    title: "Human verification & shelf-first check",
    actors: ["staff", "ops"],
    steps: [
      "Blood bank staff, the UMCH campus medical unit, or a 24-7 Ops duty verifier inspects the slip photo alongside automated safety flags.",
      "Slips are never auto-approved: a verified human must issue stock, approve live search, or reject with a clear reason (BR002).",
      "Shelf-first check verifies whether matching Hospital Stock can be cross-matched right away.",
    ],
    split: [
      {
        title: "Hospital Stock issued + 24h replacement",
        detail: "Patient receives blood from the shelf immediately; system opens a 24-hour replacement donor wave.",
        tone: "primary",
      },
      {
        title: "Live donor search (or Reject)",
        detail: "No matching stock available: approved request dispatches donor alerts immediately. Rejected slips notify the family with reason.",
        tone: "alt",
      },
    ],
    fallback: {
      trigger: "If staff miss the approval SLA",
      title: "Overdue escalation & expiry",
      detail:
        "After 5 min (emergency), 15 min (urgent), or 60 min (scheduled), Ops Desk is alerted to call the blood bank. Unfilled requests past needed_by + grace expire cleanly.",
      actors: ["ops"],
    },
    nextCaption: "Verified need triggers donor matching",
    outcome: "Shelf stock issued or live search active",
    screenHref: "/staff",
    screenLabel: "Open Staff desk",
  },
  {
    id: "stage-3",
    num: 3,
    svgTitle: "Tiered Match",
    shortTitle: "Tiered Matching",
    title: "Tiered donor matching & tele-recruitment",
    actors: ["donor", "ops"],
    steps: [
      "Round 0 alerts proven circle members only when the request carried a valid Circle Invite Code.",
      "Every 5 minutes, distance rings widen (5 km -> 10 km -> 20 km -> 35 km) using fresh donor location (<= 6 hours) or registered area.",
      "Database filters automatically skip donors inside medical rest (90d male / 120d female), ineligible verdicts, weekly alert caps, active missions, or quiet hours (bypassed for emergencies).",
      "Alerts deliver via Donor PWA push, web inbox, and Telegram.",
    ],
    fallback: {
      trigger: "If alerts do not convert in 5 minutes",
      title: "Ops & Circle Leader call queue",
      detail:
        "Ops Desk and Circle Leaders see a tele-recruitment call queue of eligible nearby or circle donors so rare groups still get respectful human outreach.",
      actors: ["ops"],
    },
    nextCaption: "Eligible donors respond in alert view",
    outcome: "Targeted alerts without donor fatigue",
    screenHref: "/leader",
    screenLabel: "Open Circle Leader console",
  },
  {
    id: "stage-4",
    num: 4,
    svgTitle: "Readiness & Ride",
    shortTitle: "Health & Transport",
    title: "Health readiness, backup promotion & transport choice",
    actors: ["donor", "family"],
    steps: [
      "Donor passes the Dhaka 4-cause health deferral screen; only a yes/no eligibility verdict is kept (never medical answers or disease names).",
      "First donor to accept claims the slot under a PostgreSQL FOR UPDATE row lock (BR020); extra volunteers join the warm Backup List.",
      "Medical rest intervals (90 days male / 120 days female) are verified inside the database before locking the slot.",
    ],
    split: [
      {
        title: "Self-travel (<= 3 km default)",
        detail: "Donor travels directly to the blood bank and immediately receives their 4-digit counter arrival_code.",
        tone: "primary",
      },
      {
        title: "Escorted bike or safe CNG / car voucher",
        detail: "Donor shares pickup pin and consents to pickup-only rider call access; family or Campus Charity Fund covers the fixed fare.",
        tone: "alt",
      },
    ],
    fallback: {
      trigger: "If the primary donor cancels",
      title: "Automatic warm backup promotion",
      detail:
        "PostgreSQL promotes the earliest eligible donor from the Backup List automatically (or reopens searching if none remain) and updates any assigned rider.",
      actors: ["donor", "rider"],
    },
    nextCaption: "If escorted transport is selected",
    outcome: "Locked donor + warm backup + travel mode",
    screenHref: "/donor",
    screenLabel: "Open Donor page",
  },
  {
    id: "stage-5",
    num: 5,
    svgTitle: "Pickup & Fare",
    shortTitle: "Pickup & Code",
    title: "Escorted pickup & donor-held code",
    actors: ["rider", "donor", "family"],
    steps: [
      "On-duty vetted riders browse open trips showing area and distance only (no donor name, street address, or phone before accepting).",
      "After accepting, the rider completes the spare helmet + charged phone checklist and unlocks a pre-pickup-only Call donor button (strictly while en_route before pickup_at).",
      "At pickup, the rider enters the donor-only 4-digit pickup_code verified inside a 300 m GPS geofence (with a 5-try lockout); donor phone and pickup pin vanish immediately once confirmed.",
      "Family settles the fixed published ride fare (bKash, Nagad, or card) or a Campus Charity Fund sponsors it - blood is always free.",
    ],
    fallback: {
      trigger: "If no rider accepts within 5 minutes",
      title: "Ops books safe CNG / car fallback",
      detail:
        "Ops Desk receives an attention item and books a car or CNG voucher in one action so the donor is never stranded.",
      actors: ["ops", "rider"],
    },
    nextCaption: "Donor arrives at blood bank counter",
    outcome: "Verified pickup & pre-settled fare",
    screenHref: "/rider",
    screenLabel: "Open Rider console",
  },
  {
    id: "stage-6",
    num: 6,
    svgTitle: "Counter & Leg-1",
    shortTitle: "Counter & Leg-1",
    title: "Counter handover & instant Leg-1 payout",
    actors: ["staff", "donor", "rider"],
    steps: [
      "Blood bank staff enter the donor-only 4-digit arrival_code (en_route -> at_hospital), creating Leg-1 payout_entry for the rider immediately.",
      "Hospital completes medical screening and collection; BloodRide never records a diagnosis.",
      "Staff tap one of three verdict-only buttons with a permanent DB lock - no reason is ever typed.",
    ],
    split: [
      {
        title: "Donated",
        detail: "Writes donation record, advances next_eligible_date (+90d male / +120d female), and starts the 20-minute recovery timer.",
        tone: "primary",
      },
      {
        title: "Not today / Cannot accept",
        detail: "Closes cleanly with zero medical notes, clears arrival_code, unlocks return ride if escorted, and promotes backup if needed.",
        tone: "alt",
      },
    ],
    fallback: {
      trigger: "If a counter mission sits idle",
      title: "Stale counter sweep",
      detail:
        "Hospital staff and Ops can sweep abandoned counter handovers so donors are never trapped in an active mission lock.",
      actors: ["staff", "ops"],
    },
    nextCaption: "Mandatory rest before return ride",
    outcome: "Leg-1 paid & verdict locked",
    screenHref: "/staff",
    screenLabel: "Open Counter desk",
  },
  {
    id: "stage-7",
    num: 7,
    svgTitle: "20m Rest & Track",
    shortTitle: "Rest & Cloaked Map",
    title: "DB-enforced 20-min rest & cloaked live tracking",
    actors: ["donor", "family", "ops"],
    steps: [
      "PostgreSQL enforces the mandatory 20-minute rest timer after donation; unlock_return refuses with BR030 until rest finishes.",
      "Family live board (/track/<token>) renders a 600 m random-offset cloaked route with first-name-only donor and rider badges.",
      "Coordination uses phone-filtered masked messages (regex-blocked digits) that close when the mission completes.",
    ],
    fallback: {
      trigger: "When voice coordination is urgent",
      title: "Human Ops call relay",
      detail:
        "Families can request an Ops call relay from their tracking link; Ops coordinates both sides without ever revealing a phone number.",
      actors: ["ops", "family"],
    },
    nextCaption: "Rest timer hits 00:00",
    outcome: "Protected donor recovery & cloaked tracking",
    screenHref: "/ops",
    screenLabel: "Open Ops Desk",
  },
  {
    id: "stage-8",
    num: 8,
    svgTitle: "Drop-off & Care",
    shortTitle: "Return & Care",
    title: "Return drop-off, Leg-2 payout, certificate & next-day care",
    actors: ["rider", "donor", "ops"],
    steps: [
      "Return ride unlocks after the 20-minute rest; rider takes the donor home and enters the donor-only 4-digit dropoff_code (geofenced).",
      "Confirming dropoff_code records append-only Leg-2 payout_entry and closes the mission cleanly.",
      "Donor unlocks a printable A4 Certificate of Donation and Attendance Letter on their page.",
      "Next day, the donor answers a one-tap wellness check-in (Fine or Unwell).",
    ],
    fallback: {
      trigger: "If donor replies Unwell",
      title: "Priority Ops human callback",
      detail:
        "An Unwell reply immediately opens a high-priority Ops Desk item so a coordinator calls the donor personally.",
      actors: ["ops", "donor"],
    },
    outcome: "Mission closed, Leg-2 paid & donor cared for",
    screenHref: "/donor",
    screenLabel: "Open Donor page",
  },
];

const DB_RULES: DbRuleGroup[] = [
  {
    codes: "BR001 · BR020 · BR025",
    title: "Donor rest, health gate & single mission",
    detail:
      "Enforces 90d male / 120d female medical rest, verdict-only readiness inside accept_request, and one active mission per donor via partial unique index.",
    href: "/donor",
    linkLabel: "Donor desk",
    actors: ["donor"],
  },
  {
    codes: "BR002 · BR012 · BR015 · BR017",
    title: "Slip approval, dedup & proven Round 0",
    detail:
      "Blocks alerts before human slip approval, prevents double slip decisions, blocks flagged phones, and requires a valid Circle Invite Code for Round 0.",
    href: "/request",
    linkLabel: "Request form",
    actors: ["family", "staff"],
  },
  {
    codes: "BR008 · BR031 · BR035 · BR046",
    title: "Hospital scope & shelf-first accounting",
    detail:
      "Restricts counter/slip actions to the hospital's own staff, enforces forward-only state transitions, and tracks Hospital Stock + 24h replacement.",
    href: "/staff",
    linkLabel: "Staff desk",
    actors: ["staff"],
  },
  {
    codes: "BR022 · BR023 · BR024 · BR038",
    title: "Rider duty, single trip & cloaked GPS",
    detail:
      "Row-locks first rider accept, enforces on-duty and one-trip-at-a-time rules, hides home address until accept, and hides pickup_phone after pickup_at.",
    href: "/rider",
    linkLabel: "Rider console",
    actors: ["rider"],
  },
  {
    codes: "BR030 · BR032 · BR033 · BR047",
    title: "20m DB rest & geofenced 4-digit codes",
    detail:
      "Refuses early return leg with BR030 until 20-minute rest completes, enforces 300 m pickup / 350 m drop-off geofence + 5-try lockout on donor-held pickup/arrival/dropoff codes.",
    href: "/ops",
    linkLabel: "Ops desk",
    actors: ["ops", "rider", "staff"],
  },
  {
    codes: "BR036 · BR037 · BR040-BR045",
    title: "Safety auto-block, charity funds & ride fares",
    detail:
      "Two independent reports auto-block an account, append-only payout_entry logs Leg-1/Leg-2, and charity_fund or fixed ride_payment settles fares cleanly.",
    href: "/leader",
    linkLabel: "Leader console",
    actors: ["ops", "family"],
  },
];

export default function FlowDiagram() {
  const { lang, tx } = useLang();
  const [selectedScenario, setSelectedScenario] = useState<ScenarioId>("live");
  const [selectedActor, setSelectedActor] = useState<ActorId>("all");
  const [selectedStageNum, setSelectedStageNum] = useState<number>(1);

  const activeScenario = SCENARIOS.find((s) => s.id === selectedScenario) ?? SCENARIOS[1];
  const activeStage = STAGES.find((s) => s.num === selectedStageNum) ?? STAGES[0];
  const activeScenarioNote = activeScenario.stageNotes[activeStage.num];

  // Bangla copy lives beside the English contract, so one switch repaints the whole explorer.
  const scShort = (sc: ScenarioMeta) => (lang === "bn" ? BN_SCENARIOS[sc.id].shortLabel : sc.shortLabel);
  const scHeadline = (sc: ScenarioMeta) => (lang === "bn" ? BN_SCENARIOS[sc.id].headline : sc.headline);
  const scSummary = (sc: ScenarioMeta) => (lang === "bn" ? BN_SCENARIOS[sc.id].summary : sc.summary);
  const scBadges = (sc: ScenarioMeta) => (lang === "bn" ? BN_SCENARIOS[sc.id].badges.map((text, i) => ({ text, tone: sc.badges[i].tone })) : sc.badges);
  const scNote = (sc: ScenarioMeta, num: number) =>
    lang === "bn" ? BN_SCENARIOS[sc.id].stageNotes[num] : sc.stageNotes[num];
  const actorLabel = (id: ActorId) => (lang === "bn" ? BN_ACTORS[id] : ACTORS.find((a) => a.id === id)?.label ?? id);
  const actorMetaLabel = (id: Exclude<ActorId, "all">) => (lang === "bn" ? BN_ACTOR_META[id] : ACTOR_META[id].label);
  const stageTitle = (stage: Stage) => (lang === "bn" ? BN_STAGES[stage.num].title : stage.title);
  const stageShort = (stage: Stage) => (lang === "bn" ? BN_STAGES[stage.num].shortTitle : stage.shortTitle);
  // The desktop SVG used to print `stage.svgTitle` raw, so the diagram stayed English at 1440
  // while the same stages rendered in Bangla at 390 (audit 10C P1-2). One helper, both renderers.
  const svgStageTitle = (stage: Stage) => (lang === "bn" ? BN_STAGES[stage.num].svgTitle : stage.svgTitle);
  const svgActorCaption = (stage: Stage) =>
    stage.actors
      .map((a) => (lang === "bn" ? BN_ACTOR_META[a] : ACTOR_META[a].label.split(" ")[0]))
      .join(" · ");
  const stageSteps = (stage: Stage) => (lang === "bn" ? BN_STAGES[stage.num].steps : stage.steps);
  const stageOutcome = (stage: Stage) => (lang === "bn" ? BN_STAGES[stage.num].outcome : stage.outcome);
  const stageScreen = (stage: Stage) => (lang === "bn" ? BN_STAGES[stage.num].screenLabel : stage.screenLabel);
  const fallbackTrigger = (stage: Stage) => (lang === "bn" ? BN_STAGES[stage.num].fallback.trigger : stage.fallback.trigger);
  const fallbackTitle = (stage: Stage) => (lang === "bn" ? BN_STAGES[stage.num].fallback.title : stage.fallback.title);
  const fallbackDetail = (stage: Stage) => (lang === "bn" ? BN_STAGES[stage.num].fallback.detail : stage.fallback.detail);
  const splitTitle = (stage: Stage, i: number, fallback: string) =>
    lang === "bn" ? (BN_STAGES[stage.num].split?.[i]?.title ?? fallback) : fallback;
  const splitDetail = (stage: Stage, i: number, fallback: string) =>
    lang === "bn" ? (BN_STAGES[stage.num].split?.[i]?.detail ?? fallback) : fallback;

  const stageMatchesActor = (stage: Stage) => {
    if (selectedActor === "all") return true;
    if (stage.actors.includes(selectedActor)) return true;
    if (stage.fallback.actors.includes(selectedActor)) return true;
    return false;
  };

  const stageMatchesScenario = (stageNum: number) => activeScenario.highlightedStages.includes(stageNum);

  const stageActive = (stage: Stage) => {
    if (selectedActor !== "all") return stageMatchesActor(stage);
    return stageMatchesScenario(stage.num);
  };

  const selectStage = (stage: Stage, shouldScroll = false) => {
    setSelectedStageNum(stage.num);
    if (shouldScroll) {
      const el = document.getElementById(stage.id);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  return (
    <main className="container flow-page">
      <div className="flow-header">
        <h1>{tx("How BloodRide BD works from start to finish", "BloodRide BD শুরু থেকে শেষ পর্যন্ত কীভাবে কাজ করে")}</h1>
        <p className="lead">
          {tx(
            "Interactive 8-stage architecture and safety explorer. Switch between live clinical scenarios or trace a specific person to see every human gate, geofenced code, and PostgreSQL guarantee.",
            "৮ ধাপের ইন্টারঅ্যাকটিভ কাঠামো ও নিরাপত্তা বিবরণ। লাইভ ক্লিনিক্যাল পরিস্থিতি বদলান, অথবা নির্দিষ্ট একজনকে বেছে দেখুন প্রতিটি মানুষের যাচাই, জিওফেন্স কোড ও PostgreSQL নিশ্চয়তা।",
          )}
        </p>
        <div className="flow-header-meta">
          <span className="pill-badge crimson">{tx("Blood is always free", "রক্ত সবসময় বিনামূল্যে")}</span>
          <span className="pill-badge emerald">{tx("Zero family phone exposure", "পরিবারের ফোন নম্বর কখনো প্রকাশ পায় না")}</span>
          <span className="pill-badge">{tx("UMCH pilot + Dhaka blood banks", "UMCH পাইলট + ঢাকার ব্লাড ব্যাংক")}</span>
        </div>
      </div>

      <div className="flow-controls">
        <div className="flow-control-group">
          <span className="flow-control-label">{tx("Scenario", "পরিস্থিতি")}</span>
          <div className="seg-track" role="tablist" aria-label={tx("BloodRide dispatch scenarios", "BloodRide ডিসপ্যাচ পরিস্থিতি")}>
            {SCENARIOS.map((sc) => {
              const isOn = sc.id === selectedScenario;
              return (
                <button
                  key={sc.id}
                  type="button"
                  role="tab"
                  aria-selected={isOn}
                  className={`seg-opt ${isOn ? "on" : ""}`}
                  onClick={() => {
                    setSelectedScenario(sc.id);
                    if (!sc.highlightedStages.includes(selectedStageNum)) {
                      setSelectedStageNum(sc.highlightedStages[0]);
                    }
                  }}
                >
                  {scShort(sc)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flow-control-group">
          <span className="flow-control-label">{tx("Actor lens", "কার দৃষ্টিতে")}</span>
          <div className="seg-track" role="group" aria-label={tx("Filter by actor lens", "কার দৃষ্টিতে ফিল্টার করুন")}>
            {ACTORS.map((actor) => {
              const isOn = selectedActor === actor.id;
              return (
                <button
                  key={actor.id}
                  type="button"
                  aria-pressed={isOn}
                  className={`seg-opt ${isOn ? "on" : ""}`}
                  onClick={() => setSelectedActor(actor.id)}
                >
                  {actor.dotClass ? <span className={`actor-dot ${actor.dotClass}`} /> : null}
                  {actorLabel(actor.id)}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Active Scenario Summary */}
      <section className="scenario-summary" aria-live="polite">
        <div className="scenario-summary-copy">
          <h2>{scHeadline(activeScenario)}</h2>
          <p>{scSummary(activeScenario)}</p>
        </div>
        <div className="scenario-metrics">
          {scBadges(activeScenario).map((b) => (
            <span key={b.text} className={`pill-badge ${b.tone}`}>
              {b.text}
            </span>
          ))}
        </div>
      </section>

      {/* Responsive Flow Map: Desktop 4+4 SVG + Mobile Step Rail */}
      <section className="overview-card" aria-label={tx("End-to-end 8-stage flow map", "পুরো ৮ ধাপের ফ্লো ম্যাপ")}>
        <div className="overview-head">
          <h2>{tx("End-to-end 8-stage flow map", "পুরো ৮ ধাপের ফ্লো ম্যাপ")}</h2>
          <span className="small">{tx("Select any stage to inspect its steps and safety net", "যেকোনো ধাপ বেছে তার ধাপগুলো ও নিরাপত্তা জাল দেখুন")}</span>
        </div>

        <div className="overview-desktop">
          <svg
            viewBox="0 0 980 392"
            className="overview-svg"
            role="img"
            aria-label={tx(
              "Eight-stage BloodRide BD system flow diagram with shelf-first, self-travel, and Ops safety layers",
              "শেলফ-আগে, নিজে যাতায়াত ও অপস নিরাপত্তা স্তরসহ BloodRide BD-এর ৮ ধাপের ফ্লো ডায়াগ্রাম",
            )}
          >
            <defs>
              <marker id="arrow-ink" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 1 L 9 5 L 0 9 z" fill="#0a0d12" />
              </marker>
            </defs>

            {/* Row 1: Stages 1 to 4 */}
            {STAGES.slice(0, 4).map((stage, idx) => {
              const x = 16 + idx * 242;
              const y = 18;
              const w = 216;
              const h = 104;
              const active = stageActive(stage);
              const isSelected = stage.num === selectedStageNum;
              const inScenario = stageMatchesScenario(stage.num);
              const accent = isSelected ? "#ffffff" : inScenario ? "#be123c" : "#525b6c";
              return (
                <g
                  key={stage.id}
                  className={`svg-node ${isSelected ? "is-selected" : ""} ${active ? "" : "dimmed"}`}
                  onClick={() => selectStage(stage)}
                >
                  <rect
                    className="node-box"
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    rx="14"
                    fill={isSelected ? "#0a0d12" : "#ffffff"}
                  />
                  <rect x={x + 14} y={y + 14} width={inScenario ? 26 : 16} height="4" rx="2" fill={isSelected ? "#be123c" : accent} />
                  <text x={x + 14} y={y + 38} fontSize="12" fontWeight="700" fill={isSelected ? "#b4bdd0" : accent}>
                    {lang === "bn" ? `ধাপ ${banglaNumber(stage.num)}` : `STAGE ${stage.num}`}
                  </text>
                  <text x={x + 14} y={y + 62} fontSize="15" fontWeight="700" fill={isSelected ? "#ffffff" : "#0a0d12"}>
                    {svgStageTitle(stage)}
                  </text>
                  <text x={x + 14} y={y + 84} fontSize="12.5" fontWeight="500" fill={isSelected ? "#b4bdd0" : "#525b6c"}>
                    {svgActorCaption(stage)}
                  </text>
                  {idx < 3 ? (
                    <line
                      x1={x + w + 2}
                      y1={y + h / 2}
                      x2={x + 238}
                      y2={y + h / 2}
                      stroke="#0a0d12"
                      strokeWidth="2"
                      markerEnd="url(#arrow-ink)"
                    />
                  ) : null}
                </g>
              );
            })}

            {/* Connector from Stage 4 down to Stage 5 */}
            <path
              d="M 850 122 L 850 148 L 124 148 L 124 174"
              fill="none"
              stroke="#0a0d12"
              strokeWidth="2"
              markerEnd="url(#arrow-ink)"
            />

            {/* Self-travel shortcut badge on connector */}
            <rect x="330" y="135" width="320" height="26" rx="13" fill="#dcfce7" />
            <text x="490" y="152" textAnchor="middle" fontSize="12" fontWeight="700" fill="#13793b">
              {tx("Within 3 km: Self-travel goes straight to Stage 6", "৩ কিমি ভেতরে: নিজে এলে সরাসরি ৬ নম্বর ধাপে")}
            </text>

            {/* Row 2: Stages 5 to 8 */}
            {STAGES.slice(4, 8).map((stage, idx) => {
              const x = 16 + idx * 242;
              const y = 178;
              const w = 216;
              const h = 104;
              const active = stageActive(stage);
              const isSelected = stage.num === selectedStageNum;
              const inScenario = stageMatchesScenario(stage.num);
              const accent = isSelected ? "#ffffff" : inScenario ? "#be123c" : "#525b6c";
              return (
                <g
                  key={stage.id}
                  className={`svg-node ${isSelected ? "is-selected" : ""} ${active ? "" : "dimmed"}`}
                  onClick={() => selectStage(stage)}
                >
                  <rect
                    className="node-box"
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    rx="14"
                    fill={isSelected ? "#0a0d12" : "#ffffff"}
                  />
                  <rect x={x + 14} y={y + 14} width={inScenario ? 26 : 16} height="4" rx="2" fill={isSelected ? "#be123c" : accent} />
                  <text x={x + 14} y={y + 38} fontSize="12" fontWeight="700" fill={isSelected ? "#b4bdd0" : accent}>
                    {lang === "bn" ? `ধাপ ${banglaNumber(stage.num)}` : `STAGE ${stage.num}`}
                  </text>
                  <text x={x + 14} y={y + 62} fontSize="15" fontWeight="700" fill={isSelected ? "#ffffff" : "#0a0d12"}>
                    {svgStageTitle(stage)}
                  </text>
                  <text x={x + 14} y={y + 84} fontSize="12.5" fontWeight="500" fill={isSelected ? "#b4bdd0" : "#525b6c"}>
                    {svgActorCaption(stage)}
                  </text>
                  {idx < 3 ? (
                    <line
                      x1={x + w + 2}
                      y1={y + h / 2}
                      x2={x + 238}
                      y2={y + h / 2}
                      stroke="#0a0d12"
                      strokeWidth="2"
                      markerEnd="url(#arrow-ink)"
                    />
                  ) : null}
                </g>
              );
            })}

            {/* Bottom Oversight & Proven Circles band */}
            <g className={selectedActor === "all" || selectedActor === "ops" ? "" : "svg-node dimmed"}>
              <rect x="16" y="310" width="612" height="66" rx="14" fill="#fef3c7" />
              <text x="32" y="336" fontSize="12" fontWeight="700" fill="#b45309">
                {tx("OPS & LEADER SAFETY NET (CONTINUOUS WATCH)", "অপস ও লিডারের নিরাপত্তা বলয় (সার্বক্ষণিক নজর)")}
              </text>
              <text x="32" y="358" fontSize="12.5" fontWeight="500" fill="#28303f">
                {tx(
                  "5m overdue chase · Tele-recruitment call queue · Car fallback · Call relay · Unwell callback",
                  "৫ মিনিটে তাগাদা · ফোনে ডোনার খোঁজার সারি · গাড়ির বিকল্প · কল রিলে · শরীর খারাপে কলব্যাক",
                )}
              </text>
            </g>

            <g className={selectedActor === "all" || selectedActor === "donor" || selectedActor === "family" ? "" : "svg-node dimmed"}>
              <rect x="648" y="310" width="316" height="66" rx="14" fill="#ffffff" />
              <text x="664" y="336" fontSize="12" fontWeight="700" fill="#0a0d12">
                PROVEN CIRCLES &amp; CHARITY FUND
              </text>
              <text x="664" y="358" fontSize="12.5" fontWeight="500" fill="#28303f">
                Valid Invite Code for Round 0 · Sponsored rides
              </text>
            </g>
          </svg>
        </div>

        <div className="overview-mobile">
          <div className="mobile-rail-list">
            {STAGES.map((stage) => {
              const active = stageActive(stage);
              const isSelected = stage.num === selectedStageNum;
              return (
                <button
                  key={stage.id}
                  type="button"
                  className={`mobile-rail-item ${isSelected ? "is-selected" : ""} ${active ? "" : "dimmed"}`}
                  onClick={() => selectStage(stage)}
                >
                  <span>
                    <strong className="tabular">{stage.num}. {stageShort(stage)}</strong>
                    <span className="small" style={{ display: "block" }}>
                      {stage.actors.map((a) => actorMetaLabel(a)).join(" · ")}
                    </span>
                  </span>
                  <span className={`pill-badge ${isSelected ? "crimson" : ""}`}>
                    {isSelected ? tx("Selected", "বাছা হয়েছে") : tx("Inspect", "দেখুন")}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Solid Obsidian Active Stage Detail Panel */}
      <section className="dark-card active-stage-panel" aria-live="polite" aria-label={tx("Selected stage details", "বাছা ধাপের বিবরণ")}>
        <div className="spread">
          <div>
            <div className="row" style={{ gap: 8, marginBottom: 8 }}>
              <span className="pill-badge crimson tabular">{tx("Stage", "ধাপ")} {activeStage.num}</span>
              {activeStage.actors.map((actorId) => (
                <span key={actorId} className="pill-badge">
                  <span className={`actor-dot ${ACTOR_META[actorId].dotClass}`} />
                  {actorMetaLabel(actorId)}
                </span>
              ))}
            </div>
            <h2>{stageTitle(activeStage)}</h2>
          </div>
          <div className="row">
            <button
              type="button"
              className="btn secondary sm"
              onClick={() => selectStage(activeStage, true)}
            >
              {tx("Jump to stage", "ধাপে যান")}
            </button>
            <Link href={activeStage.screenHref} className="btn red sm">
              {stageScreen(activeStage)}
            </Link>
          </div>
        </div>

        <div className="active-stage-grid">
          <ul className="active-stage-steps">
            {stageSteps(activeStage).map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
          <div className="active-stage-side">
            {activeScenarioNote ? (
              <div className="active-stage-note">
                <strong>{scShort(activeScenario)}:</strong> {activeScenarioNote}
              </div>
            ) : null}
            <div>
              <span className="pill-badge ochre" style={{ marginBottom: 8 }}>
                {fallbackTrigger(activeStage)}
              </span>
              <h3 style={{ marginTop: 4 }}>{fallbackTitle(activeStage)}</h3>
              <p style={{ marginTop: 4 }}>{fallbackDetail(activeStage)}</p>
            </div>
            <p className="small" style={{ marginTop: "auto" }}>
              <strong>{tx("Outcome", "ফলাফল")}:</strong> {stageOutcome(activeStage)}
            </p>
          </div>
        </div>
      </section>

      {/* 8-Stage Detailed Spine */}
      <section className="flow-spine" aria-label={tx("Eight-stage system breakdown", "৮ ধাপের সিস্টেম বিবরণ")}>
        {STAGES.map((stage, idx) => {
          const active = stageActive(stage);
          const scenarioNote = scNote(activeScenario, stage.num);
          return (
            <div key={stage.id} id={stage.id} className={`stage-wrap ${active ? "" : "dimmed"}`}>
              <div className="stage-row">
                <article className="stage-main">
                  <div className="stage-top">
                    <div className="stage-title-group">
                      <span className={`stage-num ${scenarioNote ? "focus" : ""}`}>{stage.num}</span>
                      <h2>{stageTitle(stage)}</h2>
                    </div>
                    <div className="stage-actors">
                      {stage.actors.map((actorId) => (
                        <span key={actorId} className="actor-pill">
                          <span className={`actor-dot ${ACTOR_META[actorId].dotClass}`} />
                          {actorMetaLabel(actorId)}
                        </span>
                      ))}
                    </div>
                  </div>

                  {scenarioNote ? (
                    <div className="stage-scenario-note">
                      {scShort(activeScenario)}: {scenarioNote}
                    </div>
                  ) : null}

                  <ul className="stage-steps">
                    {stageSteps(stage).map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ul>

                  {stage.split ? (
                    <div className="stage-split">
                      {stage.split.map((opt, optIndex) => (
                        <div key={opt.title} className={`split-box ${opt.tone ?? ""}`}>
                          <b>{splitTitle(stage, optIndex, opt.title)}</b>
                          <p>{splitDetail(stage, optIndex, opt.detail)}</p>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <div className="stage-foot">
                    <span className="small">
                      <strong>{tx("Outcome", "ফলাফল")}:</strong> {stageOutcome(stage)}
                    </span>
                    <Link href={stage.screenHref} className="stage-link">
                      {stageScreen(stage)} &rarr;
                    </Link>
                  </div>
                </article>

                <div className="branch-arrow" aria-hidden="true">
                  <svg width="36" height="24" viewBox="0 0 36 24">
                    <line x1="2" y1="12" x2="28" y2="12" stroke="#b45309" strokeWidth="2" strokeDasharray="4 3" />
                    <path d="M 24 6 L 34 12 L 24 18" fill="none" stroke="#b45309" strokeWidth="2" />
                  </svg>
                </div>
                <div className="branch-arrow-mobile" aria-hidden="true">
                  &darr; {tx("Safety net branch", "নিরাপত্তা জালের শাখা")}
                </div>
                <aside className="stage-fallback">
                  <span className="fallback-label">{fallbackTrigger(stage)}</span>
                  <h3>{fallbackTitle(stage)}</h3>
                  <p>{fallbackDetail(stage)}</p>
                </aside>
              </div>

              {idx < STAGES.length - 1 ? (
                <div className="stage-connector" aria-hidden="true">
                  <div className="stage-connector-line">
                    <svg width="20" height="22" viewBox="0 0 20 22">
                      <line x1="10" y1="0" x2="10" y2="15" stroke="#0a0d12" strokeWidth="2" />
                      <path d="M 5 12 L 10 20 L 15 12" fill="none" stroke="#0a0d12" strokeWidth="2" />
                    </svg>
                    {stage.nextCaption ? (
                      <span className="stage-connector-caption">
                        {lang === "bn" ? (BN_STAGES[stage.num].nextCaption ?? stage.nextCaption) : stage.nextCaption}
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </section>

      {/* PostgreSQL Enforcement Matrix */}
      <section className="matrix-section" aria-label={tx("Database enforcement guarantees", "ডেটাবেজের নিশ্চয়তা")}>
        <h2>{tx("PostgreSQL Enforcement Matrix (BR001-BR047)", "PostgreSQL নিশ্চয়তার ম্যাট্রিক্স (BR001-BR047)")}</h2>
        <p className="lead">
          {tx(
            "Critical medical, privacy, and financial rules are enforced in PostgreSQL triggers and procedures so no page handler or client app can bypass them.",
            "গুরুত্বপূর্ণ মেডিকেল, গোপনীয়তা ও আর্থিক নিয়মগুলো PostgreSQL ট্রিগার ও প্রসিডিউরে বাঁধা, তাই কোনো পেজ হ্যান্ডলার বা ক্লায়েন্ট অ্যাপ সেগুলো এড়িয়ে যেতে পারে না।",
          )}
        </p>

        <div className="matrix-grid">
          {DB_RULES.map((rule) => {
            const visible = selectedActor === "all" || rule.actors.includes(selectedActor);
            return (
              <article
                key={rule.codes}
                className="matrix-card"
                style={{ opacity: visible ? 1 : 0.35, transition: "opacity 0.2s ease" }}
              >
                <span className="matrix-code">{rule.codes}</span>
                <h3>{lang === "bn" ? BN_DB_RULES[rule.codes].title : rule.title}</h3>
                <p>{lang === "bn" ? BN_DB_RULES[rule.codes].detail : rule.detail}</p>
                <Link href={rule.href} className="stage-link">
                  {lang === "bn" ? BN_DB_RULES[rule.codes].linkLabel : rule.linkLabel} &rarr;
                </Link>
              </article>
            );
          })}
        </div>

        <div className="role-links-strip">
          <div>
            <strong>{tx("Jump to live role surfaces", "সরাসরি কাজের পেজে যান")}</strong>
            <span className="small" style={{ display: "block" }}>
              {tx("Every stage above maps directly to an operational screen.", "উপরের প্রতিটি ধাপ সরাসরি একটি কাজের পেজের সঙ্গে যুক্ত।")}
            </span>
          </div>
          <div className="role-links-group">
            <Link href="/request" className="btn sm red">{tx("Request blood", "রক্তের আবেদন")}</Link>
            <Link href="/staff" className="btn sm ghost">{tx("Hospital staff", "হাসপাতাল স্টাফ")}</Link>
            <Link href="/donor" className="btn sm ghost">{tx("Donor", "ডোনার")}</Link>
            <Link href="/rider" className="btn sm ghost">{tx("Rider", "রাইডার")}</Link>
            <Link href="/ops" className="btn sm ghost">{tx("Ops desk", "অপস ডেস্ক")}</Link>
            <Link href="/leader" className="btn sm ghost">{tx("Circle leader", "সার্কেল লিডার")}</Link>
            <Link href="/posters" className="btn sm ghost">{tx("QR posters", "QR পোস্টার")}</Link>
          </div>
        </div>
      </section>
    </main>
  );
}
