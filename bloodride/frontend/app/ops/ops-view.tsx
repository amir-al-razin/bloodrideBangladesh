"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import SignIn from "@/components/sign-in";
import Map from "@/app/track/[token]/map";
import {
  COMPONENTS,
  GROUPS,
  del,
  get,
  getMe,
  post,
  when,
  type Hospital,
  type Me,
  type OpsAttentionItem,
  type OpsCharityFundsResponse,
  type OpsCohort,
  type OpsTeleRecruitResponse,
} from "@/lib/api";
import { componentLabelLang, enumLabel, useLang, errorText } from "@/lib/i18n";

type Mission = {
  mission_id: number;
  donor_name: string;
  blood_group: string;
  status: string;
  hospital: string;
  last_move: string;
  hospital_lat: string | null;
  hospital_lng: string | null;
  rider_lat: string | null;
  rider_lng: string | null;
  rider_name?: string | null;
  rider_phone?: string | null;
};
type Reports = Record<string, Record<string, unknown>[]>;
type Contact = { contact_id: number; role: string; name: string; phone: string };
type Relay = {
  relay_id: number;
  request_id: number;
  note: string | null;
  created_at: string;
  blood_group: string;
  hospital: string;
  asked_by: string;
  asked_by_name: string;
  asked_by_phone: string;
  other_name: string | null;
  other_phone: string | null;
};

type OpsTab = "all" | "attention" | "calls" | "flight" | "funds" | "reports";

const URGENT_KINDS = new Set(["late_approval", "no_rider", "unwell_donor", "code_locked", "stalled_trip"]);

const KIND: Record<string, [string, string]> = {
  late_approval: ["Waiting for a decision (escalated)", "সিদ্ধান্তের অপেক্ষা, এস্কেলেটেড"],
  no_rider: ["No rider took the trip", "কোনো রাইডার ট্রিপ নেননি"],
  stalled_trip: ["Trip stopped moving", "ট্রিপ এগোচ্ছে না"],
  unwell_donor: ["Donor felt unwell", "ডোনারের শরীর খারাপ"],
  call_waiting: ["Somebody asked for a phone call", "কেউ ফোন কলে অনুরোধ করেছেন"],
  blocked_number: ["Number blocked", "নম্বর ব্লক করা"],
  code_locked: ["Arrival/pickup code locked (BR039)", "আগমন/পিকআপ কোড লক (BR039)"],
  collusion_pair: ["Repeated pair alert (collusion review)", "বারবার একই জোড়া, যাচাই দরকার"],
  tele_recruit_needed: ["Tele-recruitment needed", "ফোনে খোঁজা দরকার"],
  fare_help: ["Family asked for fare help", "পরিবার ভাড়া সহায়তা চেয়েছে"],
};

const REPORTS_META: [string, string, string][] = [
  [
    "approval_wait",
    "1. How long a blood bank takes to decide (median minutes)",
    "If a hospital’s median wait sits above 10 minutes, call its blood bank contact or verify overdue slips from Ops.",
  ],
  [
    "unfilled",
    "2. Requests per circle, and how many were filled",
    "Where still searching or cancelled stays high for a circle, run a community drive to recruit more active donors.",
  ],
  [
    "circle_yield",
    "3. Of the donors we alerted in a circle, how many said yes",
    "Recruit where accepted % is strong; where many donors are alerted but few say yes, remind members to update availability.",
  ],
  [
    "referrals",
    "4. The referral chain, and the donations that came from it",
    "Thank top inviters and ask them to help seed new circles; never tell an inviter whether a specific invitee donated.",
  ],
  [
    "rider_fares",
    "5. What each rider completed and what they are owed",
    "Settle fares in BDT for completed trips on payday, and call any rider with an open trip that has not closed.",
  ],
];

// Bangla wording for the same five reports, by key.
const REPORTS_BN: Record<string, { title: string; hint: string }> = {
  approval_wait: {
    title: "১. ব্লাড ব্যাংক সিদ্ধান্ত নিতে কত সময় নেয় (মিডিয়ান মিনিট)",
    hint: "কোনো হাসপাতালের মিডিয়ান অপেক্ষা ১০ মিনিটের বেশি হলে তার ব্লাড ব্যাংক যোগাযোগে ফোন করুন, অথবা অপস থেকে দেরি হওয়া স্লিপ যাচাই করুন।",
  },
  unfilled: {
    title: "২. সার্কেল অনুযায়ী আবেদন, আর কতগুলো পূরণ হয়েছে",
    hint: "কোনো সার্কেলে খোঁজা বা বাতিল বেশি থাকলে ওই কমিউনিটিতে সক্রিয় ডোনার খোঁজার ড্রাইভ চালান।",
  },
  circle_yield: {
    title: "৩. সার্কেলে যাদের জানানো হয়েছে, তাদের কতজন রাজি হয়েছেন",
    hint: "যেখানে রাজির হার ভালো সেখানে খোঁজ বাড়ান; যেখানে অনেককে জানানো হয় কিন্তু কম রাজি হন, সদস্যদের প্রস্তুতির তথ্য হালনাগাদ করতে বলুন।",
  },
  referrals: {
    title: "৪. রেফারেলের শিকল, আর তা থেকে আসা রক্তদান",
    hint: "সবচেয়ে বেশি আমন্ত্রণকারীদের ধন্যবাদ দিন ও নতুন সার্কেল গড়তে সাহায্য চান; কোনো আমন্ত্রণকারীকে কখনো বলবেন না তাঁর আমন্ত্রিত কেউ রক্ত দিয়েছেন কিনা।",
  },
  rider_fares: {
    title: "৫. প্রত্যেক রাইডার কী সম্পন্ন করেছেন আর কত পাওনা",
    hint: "পেমেন্টের দিনে সম্পন্ন ট্রিপের ভাড়া টাকায় মিটিয়ে দিন, আর যে রাইডারের ট্রিপ বন্ধ হয়নি তাঁকে ফোন করুন।",
  },
};

function pretty(v: unknown): string {
  if (typeof v !== "string") return String(v ?? "");
  if (/^\d{4}-\d{2}-\d{2}T/.test(v) || /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(v)) {
    const d = new Date(v.replace(" ", "T"));
    if (!isNaN(d.getTime())) return when(v);
  }
  return v;
}

// A report column is a database name until somebody names it. Ops reads these numbers under time
// pressure, so the heading is spoken in the same language as the rest of the desk.
const COL: Record<string, string> = {
  mission_id: "মিশন আইডি",
  donor_name: "ডোনারের নাম",
  blood_group: "রক্তের গ্রুপ",
  status: "অবস্থা",
  hospital: "হাসপাতাল",
  last_move: "সর্বশেষ নড়াচড়া",
  decided: "সিদ্ধান্ত",
  median_minutes: "মধ্যক (মিনিট)",
  slowest_minutes: "সর্বোচ্চ (মিনিট)",
  chased_by_ops: "অপস তাগাদা দিয়েছে",
  requests: "আবেদন",
  filled: "পূরণ",
  still_searching: "খোঁজা চলছে",
  cancelled: "বাতিল",
  circle: "সার্কেল",
  kind: "ধরন",
  donors_alerted: "যাদের জানানো",
  donors_accepted: "যারা রাজি",
  accepted_pct: "রাজির হার (%)",
  avg_km: "গড় কিমি",
  people_in_chain: "শৃঙ্খলে মানুষ",
  deepest_level: "গভীরতম স্তর",
  donations_from_chain: "শৃঙ্খল থেকে রক্তদান",
  inviter: "আমন্ত্রণকারী",
  trips_completed: "সম্পন্ন ট্রিপ",
  trips_open: "খোলা ট্রিপ",
  fares_bdt: "ভাড়া (Tk)",
  avg_fare_bdt: "গড় ভাড়া (Tk)",
  plate_no: "নম্বর প্লেট",
  rider_type: "রাইডারের ধরন",
  rider: "রাইডার",
  rider_name: "রাইডারের নাম",
};

const ENUM_COLUMNS: Record<string, "mission" | "rider_type" | "community_kind"> = {
  status: "mission",
  rider_type: "rider_type",
  kind: "community_kind",
};

// The attention list is written by a database view, so its sentence is English. Ops reads this in
// Bangla too, so the sentence is rebuilt here from the kind and the id it already carries.
function attentionWhat(it: OpsAttentionItem, lang: string, hospital: string | undefined): string {
  if (lang !== "bn") return it.what;
  const place = it.hospital_name ?? hospital;
  const at = place ? ` (${place})` : "";
  const requestId = it.request_id ?? it.id;
  switch (it.kind) {
    case "late_approval":
      return `আবেদন #${it.id}${at} সিদ্ধান্ত ছাড়া অপেক্ষা করছে`;
    case "no_rider":
      return `মিশন ${it.id}-এ ৫ মিনিটের বেশি সময় ধরে কোনো রাইডার নেই`;
    case "stalled_trip":
      return `মিশন ${it.id} ২০ মিনিট ধরে এগোচ্ছে না`;
    case "unwell_donor":
      return "রক্তদানের পর একজন ডোনার শরীর খারাপ বলেছেন";
    case "call_waiting":
      return "কেউ ফোন কলে অনুরোধ করেছেন, নম্বরটি কল তালিকায় আছে";
    case "blocked_number":
      return "রিপোর্টের পর এই নম্বরটি ব্লক করা হয়েছে";
    case "code_locked":
      return "আগমন বা পিকআপ কোড ৫ বার ভুল হয়েছে (BR039)";
    case "collusion_pair":
      return "একই জোড়া বারবার এসেছে, যাচাই দরকার";
    case "tele_recruit_needed": {
      // `whole_blood` is a database enum; ops reads a component name.
      const what = it.component ? ` ${componentLabelLang(it.component, "bn")}` : "";
      return `আবেদন #${requestId}${at} - ${it.blood_group ?? ""}${what} ফোনে ডোনার খোঁজা দরকার`;
    }
    case "fare_help":
      return `আবেদন #${requestId}${at} - পরিবার রাইডের ভাড়া বহনের অনুরোধ করেছে`;
    default:
      return it.what;
  }
}

/**
 * The action every "needs a human" card was missing: phone the number we were given, then record
 * that the call happened. Three kinds of card could never be cleared before, and two of them had
 * no number to call (audit 10B P1-4).
 */
function HumanRow({
  item,
  onResolve,
}: {
  item: OpsAttentionItem;
  onResolve: (kind: string, id: number) => Promise<void>;
}) {
  const { tx } = useLang();
  const numbers = [item.phone, item.other_phone].filter((p): p is string => Boolean(p));
  return (
    <div className="row" style={{ gap: 8 }}>
      {numbers.map((phone, index) => (
        <a key={`${phone}-${index}`} className="btn ghost sm tabular" href={`tel:${phone}`}>
          {tx("Call", "কল")} {phone}
        </a>
      ))}
      <button type="button" className="btn sm" onClick={() => onResolve(item.kind, item.id)}>
        {tx("Mark called & resolve", "কল করা হয়েছে, সম্পন্ন করুন")}
      </button>
    </div>
  );
}

function Table({ rows }: { rows: Record<string, unknown>[] }) {
  const { lang, tx } = useLang();
  if (!rows || rows.length === 0) return <p className="small">{tx("No rows yet.", "এখনো কোনো সারি নেই।")}</p>;
  const cols = Object.keys(rows[0]);
  return (
    <div className="report-scroll">
      <table className="tabular" style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8125rem" }}>
        <thead>
          <tr>
            {cols.map((c) => (
              <th
                key={c}
                style={{
                  textAlign: "left",
                  padding: "10px 12px",
                  borderBottom: "1px solid var(--border)",
                  color: "var(--muted)",
                  fontWeight: 600,
                  whiteSpace: "nowrap",
                }}
              >
                {lang === "bn" && COL[c] ? COL[c] : c.replace(/_/g, " ")}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {cols.map((c) => (
                <td key={c} style={{ padding: "10px 12px", borderBottom: "1px solid var(--border)" }}>
                  {ENUM_COLUMNS[c] && typeof r[c] === "string"
                    ? enumLabel(ENUM_COLUMNS[c], String(r[c]), lang)
                    : pretty(r[c])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function OpsView() {
  const { lang, tx } = useLang();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [tab, setTab] = useState<OpsTab>("all");
  const [attention, setAttention] = useState<{ count: number; items: OpsAttentionItem[] } | null>(null);
  const [live, setLive] = useState<Mission[]>([]);
  const [mapMissionId, setMapMissionId] = useState<number | null>(null);
  const [reports, setReports] = useState<Reports | null>(null);
  const [calls, setCalls] = useState<Relay[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [teleRecruit, setTeleRecruit] = useState<OpsTeleRecruitResponse | null>(null);
  const [fundsData, setFundsData] = useState<OpsCharityFundsResponse | null>(null);
  const [cohorts, setCohorts] = useState<OpsCohort[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  // Contacts form
  const [role, setRole] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [savingContact, setSavingContact] = useState(false);

  // Charity fund contribution & sponsorship forms
  const [contribFundId, setContribFundId] = useState<string>("");
  const [contribAmount, setContribAmount] = useState<string>("500");
  const [contribNote, setContribNote] = useState<string>("");
  const [sponsorMissionId, setSponsorMissionId] = useState<string>("");
  const [sponsorFundId, setSponsorFundId] = useState<string>("");

  // Thalassemia cohort creation form
  const [cohortName, setCohortName] = useState("");
  const [cohortPhone, setCohortPhone] = useState("");
  const [cohortUhid, setCohortUhid] = useState("");
  const [cohortHospitalId, setCohortHospitalId] = useState("");
  const [cohortGroup, setCohortGroup] = useState("B+");
  const [cohortComponent, setCohortComponent] = useState("rcc");
  const [cohortInterval, setCohortInterval] = useState("21");
  const [cohortDue, setCohortDue] = useState("");
  const [cohortDonorIds, setCohortDonorIds] = useState("");

  const loadMe = useCallback(() => { getMe().then(setMe).catch(() => setMe(null)); }, []);
  const load = useCallback(() => {
    get<{ count: number; items: OpsAttentionItem[] }>("/api/ops/attention").then(setAttention).catch(() => {});
    get<Mission[]>("/api/ops/live").then(setLive).catch(() => {});
    get<Reports>("/api/ops/reports").then(setReports).catch(() => {});
    get<Relay[]>("/api/ops/calls").then(setCalls).catch(() => {});
    get<Contact[]>("/api/ops/contacts").then(setContacts).catch(() => {});
    get<OpsTeleRecruitResponse>("/api/ops/tele-recruit").then(setTeleRecruit).catch(() => {});
    get<OpsCharityFundsResponse>("/api/ops/funds").then((d) => {
      setFundsData(d);
      if (d.funds.length > 0) {
        setContribFundId((p) => p || String(d.funds[0].fund_id));
        setSponsorFundId((p) => p || String(d.funds[0].fund_id));
      }
    }).catch(() => {});
    get<OpsCohort[]>("/api/ops/cohorts").then(setCohorts).catch(() => {});
    get<Hospital[]>("/api/hospitals").then((hs) => {
      setHospitals(hs);
      if (hs.length > 0) setCohortHospitalId((p) => p || String(hs[0].hospital_id));
    }).catch(() => {});
  }, []);

  useEffect(loadMe, [loadMe]);
  useEffect(() => {
    if (!me || me.account_type !== "admin") return;
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [me, load]);

  async function call(path: string, body?: object, doneMsg: string = tx("Done.", "সম্পন্ন।")) {
    setNote("");
    setError("");
    try {
      await post(path, body ?? {});
      setNote(doneMsg);
      load();
    } catch (err) {
      setError(errorText(err, lang));
    }
  }

  /** One yes/no before anything irreversible, in the reader's language. */
  function ask(en: string, bn: string): boolean {
    return confirm(tx(en, bn));
  }

  /** Clear one attention item once the human has actually done the human part. */
  async function resolveAttention(kind: string, id: number) {
    await call(
      `/api/ops/attention/${kind}/${id}/ack`,
      {},
      tx("Marked as handled.", "সম্পন্ন হিসেবে চিহ্নিত হয়েছে।"),
    );
  }

  async function addContact(e: React.FormEvent) {
    e.preventDefault();
    setNote("");
    setError("");
    setSavingContact(true);
    try {
      await post("/api/ops/contacts", { role, name: contactName, phone: contactPhone });
      setRole("");
      setContactName("");
      setContactPhone("");
      setNote(tx("On-call number added.", "অন-কল নম্বর যোগ হয়েছে।"));
      load();
    } catch (err) {
      setError(errorText(err, lang));
    } finally {
      setSavingContact(false);
    }
  }

  async function removeContact(c: Contact) {
    if (
      !confirm(
        tx(
          `Remove ${c.name} (${c.role}) from the on-call list?`,
          `${c.name} (${c.role})-কে অন-কল তালিকা থেকে সরাবেন?`,
        ),
      )
    ) {
      return;
    }
    setNote("");
    setError("");
    try {
      await del(`/api/ops/contacts/${c.contact_id}`);
      setNote(tx("On-call number removed.", "অন-কল নম্বর সরানো হয়েছে।"));
      load();
    } catch (err) {
      setError(errorText(err, lang));
    }
  }

  async function contributeFund(e: React.FormEvent) {
    e.preventDefault();
    if (!contribFundId) return;
    await call(
      `/api/ops/funds/${contribFundId}/contribute`,
      { amount_bdt: Number(contribAmount), note: contribNote || undefined },
      tx("Charity fund contribution recorded.", "চ্যারিটি ফান্ডে অনুদান নথিভুক্ত হয়েছে।"),
    );
    setContribNote("");
  }

  async function sponsorMission(e: React.FormEvent) {
    e.preventDefault();
    if (!sponsorMissionId || !sponsorFundId) return;
    await call(
      `/api/ops/missions/${sponsorMissionId}/sponsor`,
      { fund_id: Number(sponsorFundId) },
      tx(
        `Sponsored mission #${sponsorMissionId} from the charity fund.`,
        `চ্যারিটি ফান্ড থেকে মিশন #${sponsorMissionId}-এর ভাড়া বহন করা হয়েছে।`,
      ),
    );
    setSponsorMissionId("");
  }

  async function createCohort(e: React.FormEvent) {
    e.preventDefault();
    const donor_ids = cohortDonorIds
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map(Number)
      .filter((n) => !isNaN(n));
    await call(
      "/api/ops/cohorts",
      {
        patient_name: cohortName,
        patient_phone: cohortPhone,
        patient_uhid: cohortUhid || undefined,
        hospital_id: Number(cohortHospitalId),
        blood_group: cohortGroup,
        component: cohortComponent,
        interval_days: Number(cohortInterval),
        next_due_date: cohortDue || undefined,
        donor_ids,
      },
      tx("Thalassemia cohort created.", "থ্যালাসেমিয়া দল তৈরি হয়েছে।"),
    );
    setCohortName("");
    setCohortPhone("");
    setCohortUhid("");
    setCohortDonorIds("");
  }

  if (me === undefined) {
    return (
      <div className="stack" role="status" aria-live="polite" style={{ marginTop: 24, minHeight: "56vh" }}>
        <span className="sr-only">{tx("Loading the ops desk", "অপস ডেস্ক লোড হচ্ছে")}</span>
        <div className="skeleton" style={{ height: 96 }} aria-hidden="true" />
        <div className="skeleton" style={{ height: 160 }} aria-hidden="true" />
        <div className="skeleton" style={{ height: 160 }} aria-hidden="true" />
      </div>
    );
  }
  if (!me || me.account_type !== "admin") {
    return (
      <div className="card" style={{ maxWidth: 440, marginTop: 28 }}>
        <h2>{tx("Ops sign in", "অপস সাইন ইন")}</h2>
        <p className="small">
          {tx("This is the BloodRide team's desk. Hospital staff have their own page at ", "এটি BloodRide টিমের ডেস্ক। হাসপাতালের স্টাফদের আলাদা পেজ ")}
          <Link href="/staff">/staff</Link>.
        </p>
        <SignIn
          onDone={loadMe}
          hint={tx("Demo: 01700000000 - password bloodride123", "ডেমো: 01700000000 - পাসওয়ার্ড bloodride123")}
        />
      </div>
    );
  }

  return (
    <>
      <div className="spread" style={{ marginTop: 20 }}>
        <div>
          <b>{tx("Ops desk", "অপস ডেস্ক")}</b>
          <span className="small" style={{ display: "block" }}>
            {me.full_name} - {tx("refreshes every 15 seconds", "প্রতি ১৫ সেকেন্ডে রিফ্রেশ হয়")}
          </span>
        </div>
        <div className="row">
          <Link className="btn ghost sm" href="/staff">{tx("Approvals", "অনুমোদন")}</Link>
          <Link className="btn ghost sm" href="/admin">{tx("Admin", "অ্যাডমিন")}</Link>
          <button type="button" className="btn ghost sm" onClick={async () => { await post("/api/auth/logout"); setMe(null); }}>
            {tx("Sign out", "সাইন আউট")}
          </button>
        </div>
      </div>

      <div className="kpi-strip" style={{ marginTop: 20 }}>
        <div className="kpi-cell">
          <span className="kpi-label">{tx("Needs human", "সহায়তা দরকার")}</span>
          <span className="kpi-value" style={(attention?.count ?? 0) > 0 ? { color: "var(--crimson)" } : undefined}>{attention?.count ?? 0}</span>
        </div>
        <div className="kpi-cell">
          <span className="kpi-label">{tx("Calls waiting", "কল অপেক্ষায়")}</span>
          <span className="kpi-value">{calls.length}</span>
        </div>
        <div className="kpi-cell">
          <span className="kpi-label">{tx("In flight", "চলমান")}</span>
          <span className="kpi-value">{live.length}</span>
        </div>
        <div className="kpi-cell">
          <span className="kpi-label">{tx("Tele-recruit", "ফোনে খোঁজা")}</span>
          <span className="kpi-value">{teleRecruit?.count ?? 0}</span>
        </div>
      </div>

      {note && <p className="notice ok" style={{ marginTop: 16 }} role="status">{note}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      <div className="tabs" role="tablist" aria-label={tx("Ops desk sections", "অপস ডেস্কের অংশ")}>
        <button type="button" role="tab" aria-selected={tab === "all"} className={tab === "all" ? "on" : ""} onClick={() => setTab("all")}>
          {tx("All", "সব")}
        </button>
        <button type="button" role="tab" aria-selected={tab === "attention"} className={tab === "attention" ? "on" : ""} onClick={() => setTab("attention")}>
          {tx("Needs Human", "সহায়তা দরকার")} {(attention?.count ?? 0) > 0 && <span className="count">{attention?.count}</span>}
        </button>
        <button type="button" role="tab" aria-selected={tab === "calls"} className={tab === "calls" ? "on" : ""} onClick={() => setTab("calls")}>
          {tx("Relay Calls", "কল রিলে")} {calls.length > 0 && <span className="count">{calls.length}</span>}
        </button>
        <button type="button" role="tab" aria-selected={tab === "flight"} className={tab === "flight" ? "on" : ""} onClick={() => setTab("flight")}>
          {tx("In Flight", "চলমান")} {live.length > 0 && <span className="count">{live.length}</span>}
        </button>
        <button type="button" role="tab" aria-selected={tab === "funds"} className={tab === "funds" ? "on" : ""} onClick={() => setTab("funds")}>
          {tx("Charity Funds", "চ্যারিটি ফান্ড")}
        </button>
        <button type="button" role="tab" aria-selected={tab === "reports"} className={tab === "reports" ? "on" : ""} onClick={() => setTab("reports")}>
          {tx("Reports", "রিপোর্ট")}
        </button>
      </div>

      {(tab === "all" || tab === "attention") && (
        <section>
          <h2>{tx("Needs a human", "সহায়তা দরকার")} {attention && attention.count > 0 && <span className="count">{attention.count}</span>}</h2>
          {attention?.items.length === 0 && (
            <p className="card soft" style={{ marginTop: 12 }}>
              {tx("Nothing needs chasing right now.", "এখন তাড়া করার মতো কিছু নেই।")}
            </p>
          )}
          {attention?.items.map((it) => {
            const isUrgent = URGENT_KINDS.has(it.kind);
            return (
              <article className={`${isUrgent ? "dark-card" : "card"} stack`} key={`${it.kind}-${it.id}`} style={{ marginTop: 12 }}>
                <div className="spread">
                  <span>
                    <b>{KIND[it.kind] ? tx(KIND[it.kind][0], KIND[it.kind][1]) : it.kind}</b>
                    <span className="small" style={{ display: "block" }}>
                      {attentionWhat(it, lang, hospitals.find((h) => h.hospital_id === it.hospital_id)?.name)}
                    </span>
                  </span>
                  <span className="pill-badge ochre tabular">{when(it.since)}</span>
                </div>

                {it.kind === "late_approval" && (
                  <div className="row" style={{ gap: 8 }}>
                    {/* The operator has to look at the slip before approving it. The button used to
                        approve whatever was on the list without opening it (audit 10B P2-15). */}
                    <Link className="btn ghost sm" href={`/staff?request=${it.id}`}>
                      {tx("Open the slip", "স্লিপটি খুলুন")}
                    </Link>
                    <button
                      type="button"
                      className="btn red sm"
                      onClick={() =>
                        !ask(
                          "Approve this slip from the Ops desk without opening it? Every alerted donor is told when you do.",
                          "স্লিপটি না খুলেই অপস ডেস্ক থেকে অনুমোদন দেবেন? অনুমোদন দিলেই সব ডোনারকে জানানো হবে।",
                        )
                          ? undefined
                          : call(
                          `/api/ops/requests/${it.id}/verify`,
                          { approve: true },
                          tx(
                            `Request #${it.id} verified by Ops duty and donors alerted.`,
                            `অপস ডিউটি থেকে আবেদন #${it.id} যাচাই হয়েছে, ডোনারদের জানানো হয়েছে।`,
                          ),
                        )
                      }
                    >
                      {tx("Ops Verify & Alert Donors", "অপস যাচাই ও ডোনার অ্যালার্ট")}
                    </button>
                    <button
                      type="button"
                      className="btn ghost sm"
                      onClick={() =>
                        call(
                          `/api/ops/requests/${it.id}/verify`,
                          { approve: false },
                          tx(`Request #${it.id} rejected by Ops duty.`, `অপস ডিউটি আবেদন #${it.id} বাতিল করেছে।`),
                        )
                      }
                    >
                      {tx("Reject", "বাতিল করুন")}
                    </button>
                  </div>
                )}

                {it.kind === "no_rider" && (
                  <div className="row" style={{ gap: 8 }}>
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() =>
                        call(
                          `/api/ops/missions/${it.id}/voucher`,
                          {},
                          tx(
                            `CNG/car voucher approved for mission #${it.id}.`,
                            `মিশন #${it.id}-এর সিএনজি/কার ভাউচার অনুমোদিত হয়েছে।`,
                          ),
                        )
                      }
                    >
                      {tx("Approve CNG/Car Voucher", "সিএনজি/কার ভাউচার অনুমোদন")}
                    </button>
                    <button
                      type="button"
                      className="btn ghost sm"
                      onClick={() =>
                        call(
                          `/api/ops/missions/${it.id}/car`,
                          {},
                          tx(`Car booked for mission #${it.id}.`, `মিশন #${it.id}-এর জন্য গাড়ি বুক হয়েছে।`),
                        )
                      }
                    >
                      {tx("Book and pay for a car", "গাড়ি বুক করে ভাড়া দিন")}
                    </button>
                  </div>
                )}

                {it.kind === "blocked_number" && (
                  <div className="spread">
                    <span className="small">
                      {tx(
                        "Blocked automatically by two reports. The reports stay on record either way.",
                        "দুটি অভিযোগে নিজে নিজেই ব্লক হয়েছে। অভিযোগ যেভাবেই হোক নথিতে থাকবে।",
                      )}
                    </span>
                    <button type="button" className="btn ghost sm" onClick={() => call(`/api/ops/numbers/${it.id}/unblock`, {}, tx("Number unblocked.", "নম্বরটি ব্লকমুক্ত হয়েছে।"))}>
                      {tx("Unblock", "ব্লক সরান")}
                    </button>
                  </div>
                )}

                {it.kind === "code_locked" && (
                  <div className="spread" style={{ paddingTop: 10, borderTop: "1px solid rgba(255, 255, 255, 0.14)" }}>
                    <span className="small">
                      {tx(
                        `5 failed code attempts on mission #${it.id}. Call the donor and rider/staff to verify identity.`,
                        `মিশন #${it.id}-এ ৫ বার ভুল কোড। ডোনার ও রাইডার/স্টাফকে ফোন করে পরিচয় যাচাই করুন।`,
                      )}
                    </span>
                    <div className="row" style={{ gap: 8 }}>
                      {it.phone && (
                        <a className="btn ghost sm tabular" href={`tel:${it.phone}`}>
                          {tx("Call", "কল")} {it.phone}
                        </a>
                      )}
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() =>
                          call(
                            `/api/ops/missions/${it.mission_id ?? it.id}/unlock-code`,
                            {},
                            tx(
                              "PIN unlocked. Tell the donor or rider to try the four digits again.",
                              "পিন ব্লকমুক্ত হয়েছে। ডোনার বা রাইডারকে আবার চারটি সংখ্যা চেষ্টা করতে বলুন।",
                            ),
                          )
                        }
                      >
                        {tx("Unlock PIN", "পিন ব্লকমুক্ত করুন")}
                      </button>
                    </div>
                  </div>
                )}

                {it.kind === "fare_help" && (
                  <div className="spread" style={{ paddingTop: 10, borderTop: "var(--hairline)" }}>
                    <span className="small">
                      {tx(
                        `Request #${it.request_id ?? it.id} asked for help with the ride fare. Sponsor it from a charity fund, or call the family back.`,
                        `আবেদন #${it.request_id ?? it.id} রাইডের ভাড়ায় সহায়তা চেয়েছে। চ্যারিটি ফান্ড থেকে ভাড়া বহন করুন, অথবা পরিবারকে ফোন করুন।`,
                      )}
                    </span>
                    <div className="row" style={{ gap: 8 }}>
                      {it.phone && (
                        <a className="btn ghost sm tabular" href={`tel:${it.phone}`}>
                          {tx("Call", "কল")} {it.phone}
                        </a>
                      )}
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() =>
                          ask(
                            "Spend a campus charity fund on this family's fare?",
                            "এই পরিবারের ভাড়া ক্যাম্পাস চ্যারিটি ফান্ড থেকে দেবেন?",
                          ) &&
                          call(
                            `/api/ops/requests/${it.request_id ?? it.id}/sponsor-fare`,
                            {},
                            tx("The fare is covered by a charity fund.", "ভাড়া চ্যারিটি ফান্ড থেকে বহন করা হয়েছে।"),
                          )
                        }
                      >
                        {tx("Sponsor fare", "ভাড়া বহন করুন")}
                      </button>
                    </div>
                  </div>
                )}

                {it.kind === "collusion_pair" && (
                  <div className="spread" style={{ paddingTop: 10, borderTop: "var(--hairline)" }}>
                    <span className="small">{tx("Repeated donor-rider pairing flagged for audit review.", "বারবার একই ডোনার-রাইডার জোড়া, অডিটের জন্য চিহ্নিত।")}</span>
                    <span className="pill-badge ochre">{tx("Collusion alert", "সন্দেহজনক জোড়া")}</span>
                  </div>
                )}

                {it.kind === "unwell_donor" && (
                  <div className="stack" style={{ gap: 8 }}>
                    <span className="small">{tx("Call the donor today. Nothing here is public.", "আজই ডোনারকে ফোন করুন। এখানকার কিছুই প্রকাশ্যে যায় না।")}</span>
                    <HumanRow item={it} onResolve={resolveAttention} />
                  </div>
                )}
                {it.kind === "collusion_pair" && (
                  <HumanRow item={it} onResolve={resolveAttention} />
                )}
                {it.kind === "tele_recruit_needed" && (
                  <div className="stack" style={{ gap: 8 }}>
                    <span className="small">
                      {tx(
                        "Call the candidates in the tele-recruitment queue, then mark this done.",
                        "ফোনে খোঁজার সারির প্রার্থীদের কল করুন, তারপর এটি সম্পন্ন করুন।",
                      )}
                    </span>
                    <HumanRow item={it} onResolve={resolveAttention} />
                  </div>
                )}
                {it.kind === "stalled_trip" && (
                  <div className="stack" style={{ gap: 8 }}>
                    <span className="small">{tx("Chase the rider on the phone.", "ফোনে রাইডারের খোঁজ নিন।")}</span>
                    <HumanRow item={it} onResolve={resolveAttention} />
                  </div>
                )}
              </article>
            );
          })}
        </section>
      )}

      {(tab === "all" || tab === "calls") && (
        <section>
          <h2 style={{ marginTop: tab === "all" ? 36 : 0 }}>
            {tx("Calls to make", "যাদের কল করতে হবে")} {calls.length > 0 && <span className="count">{calls.length}</span>}
          </h2>
          {calls.length === 0 && (
            <p className="card soft" style={{ marginTop: 12 }}>{tx("Nobody is waiting for a call.", "কেউ কলে অপেক্ষা করছে না।")}</p>
          )}
          {calls.map((c) => (
            <article className="card stack" key={c.relay_id} style={{ marginTop: 12 }}>
              <div className="spread">
                <span>
                  <b>
                    {c.asked_by === "family" ? tx("The family", "পরিবার") : tx("A donor", "একজন ডোনার")}{" "}
                    {tx(`on request #${c.request_id}`, `আবেদন #${c.request_id}-এ`)}
                  </b>
                  <span className="small" style={{ display: "block" }}>
                    {c.hospital} - {c.blood_group}{c.note ? ` - "${c.note}"` : ""}
                  </span>
                </span>
                <span className="pill-badge ochre tabular">{when(c.created_at)}</span>
              </div>
              <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
                <a className="btn sm tabular" href={`tel:${c.asked_by_phone}`}>
                  {tx("Call", "কল")} {c.asked_by_name} - {c.asked_by_phone}
                </a>
                {c.other_phone && (
                  <a className="btn ghost sm tabular" href={`tel:${c.other_phone}`}>
                    {tx("Call", "কল")} {c.other_name} - {c.other_phone}
                  </a>
                )}
                <button type="button" className="btn ghost sm" onClick={() => call(`/api/ops/calls/${c.relay_id}/done`, {}, tx("Call relay closed.", "কল রিলে বন্ধ হয়েছে।"))}>
                  {tx("Done", "সম্পন্ন")}
                </button>
              </div>
            </article>
          ))}

          <h2 style={{ marginTop: 36 }}>
            {tx("Tele-Recruitment Call Queue", "ফোনে খোঁজার কল সারি")} {teleRecruit && teleRecruit.count > 0 && <span className="count">{teleRecruit.count}</span>}
          </h2>
          <p className="small">
            {tx(
              "Unfilled requests past Round 2 or 15 minutes, paired with nearby eligible donors to call.",
              "রাউন্ড ২ বা ১৫ মিনিট পেরিয়ে যাওয়া অপূরণ আবেদন, সাথে কাছের উপযুক্ত ডোনারদের ফোন করার তালিকা।",
            )}
          </p>
          {(!teleRecruit || teleRecruit.requests.length === 0) ? (
            <p className="card soft" style={{ marginTop: 12 }}>
              {tx("No requests currently need tele-recruitment.", "এখন কোনো আবেদনে ফোনে খোঁজার দরকার নেই।")}
            </p>
          ) : (
            <div className="stack" style={{ marginTop: 12 }}>
              {teleRecruit.requests.map((req) => (
                <article className="card stack" key={req.request_id}>
                  <div className="spread">
                    <span>
                      <b>
                        {tx(
                          `Request #${req.request_id} - ${req.blood_group} ${componentLabelLang(req.component, lang)} (${req.bags_needed} bags)`,
                          `আবেদন #${req.request_id} - ${req.blood_group} ${componentLabelLang(req.component, lang)} (${req.bags_needed} ব্যাগ)`,
                        )}
                      </b>
                      <span className="small tabular" style={{ display: "block" }}>
                        {req.hospital} - {enumLabel("urgency", req.urgency, lang)} - {tx(`Round ${req.search_round}`, `রাউন্ড ${req.search_round}`)} -{" "}
                        {tx("needed by", "প্রয়োজন")} {when(req.needed_by)}
                      </span>
                    </span>
                    <span className="pill-badge crimson">{tx(`${req.candidates.length} candidates`, `${req.candidates.length} জন প্রার্থী`)}</span>
                  </div>
                  {req.candidates.length === 0 ? (
                    <p className="small">{tx("No eligible candidates within 15 km right now.", "১৫ কিমি ভেতরে এখন কোনো উপযুক্ত প্রার্থী নেই।")}</p>
                  ) : (
                    <ul className="divider-list">
                      {req.candidates.map((cand) => (
                        <li key={cand.donor_id} className="spread">
                          <span>
                            <b>{cand.full_name}</b>
                            <span className="small tabular" style={{ display: "block" }}>
                              {tx(`${cand.distance_km} km away`, `${cand.distance_km} কিমি দূরে`)}
                              {cand.last_donated
                                ? ` - ${tx("last donated", "শেষ রক্তদান")} ${cand.last_donated}`
                                : ` - ${tx("first-time / ready", "প্রথমবার / প্রস্তুত")}`}
                            </span>
                          </span>
                          <a className="btn ghost sm tabular" href={`tel:${cand.phone}`}>{tx("Call", "কল")} {cand.phone}</a>
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {(tab === "all" || tab === "flight") && (
        <section>
          <h2 style={{ marginTop: tab === "all" ? 36 : 0 }}>
            {tx("In flight", "চলমান")} {live.length > 0 && <span className="count">{live.length}</span>}
          </h2>
          {live.length === 0 && (
            <p className="card soft" style={{ marginTop: 12 }}>{tx("No mission is moving.", "কোনো মিশন চলছে না।")}</p>
          )}
          {live.length > 0 && (
            <div className="card stack" style={{ marginTop: 12 }}>
              <Table rows={live.map((m) => ({
                mission_id: m.mission_id,
                donor_name: m.donor_name,
                blood_group: m.blood_group,
                status: m.status,
                hospital: m.hospital,
                last_move: m.last_move,
                rider_name: m.rider_name ?? "",
              }))} />
              {live.some((m) => m.rider_phone) && (
                <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <span className="small">{tx("Call the rider", "রাইডারকে কল করুন")}:</span>
                  {live.filter((m) => m.rider_phone).map((m) => (
                    <a key={`rider-${m.mission_id}`} className="btn ghost sm tabular" href={`tel:${m.rider_phone}`}>
                      {m.rider_name ? `${m.rider_name} - ` : ""}{m.rider_phone}
                    </a>
                  ))}
                </div>
              )}
              <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <span className="small">{tx("Live map", "লাইভ ম্যাপ")}:</span>
                {live.map((m) => (
                  <button
                    key={m.mission_id}
                    type="button"
                    className={mapMissionId === m.mission_id ? "btn sm" : "btn ghost sm"}
                    onClick={() => setMapMissionId(mapMissionId === m.mission_id ? null : m.mission_id)}
                  >
                    {tx("Mission", "মিশন")} {m.mission_id} ({m.blood_group})
                  </button>
                ))}
              </div>
              {(() => {
                const selected = live.find((m) => m.mission_id === mapMissionId);
                if (!selected || !selected.hospital_lat || !selected.hospital_lng) return null;
                return (
                  <div>
                    <p className="small">
                      {tx("Mission", "মিশন")} {selected.mission_id} - {selected.hospital}
                      {selected.rider_lat
                        ? tx(" - rider live position shown", " - রাইডারের লাইভ অবস্থান দেখানো হচ্ছে")
                        : tx(" - waiting for rider GPS", " - রাইডারের জিপিএসের অপেক্ষায়")}
                    </p>
                    <Map
                      riderLat={selected.rider_lat != null ? Number(selected.rider_lat) : null}
                      riderLng={selected.rider_lng != null ? Number(selected.rider_lng) : null}
                      hospitalLat={Number(selected.hospital_lat)}
                      hospitalLng={Number(selected.hospital_lng)}
                      route={null}
                    />
                  </div>
                );
              })()}
            </div>
          )}

          <h2 style={{ marginTop: 36 }}>{tx("On call", "অন-কল")}</h2>
          <p className="small">
            {tx("Who to ring when a blood bank is late or a rider is stuck.", "ব্লাড ব্যাংক দেরি করলে বা রাইডার আটকে গেলে কাকে ফোন করবেন।")}
          </p>
          <ul className="list card" style={{ marginTop: 12 }}>
            {contacts.map((c) => (
              <li key={c.contact_id}>
                <span>
                  <b>{c.role}</b>
                  <span className="small" style={{ display: "block" }}>{c.name}</span>
                </span>
                <div className="row" style={{ gap: 8 }}>
                  <a className="btn ghost sm tabular" href={`tel:${c.phone}`}>{c.phone}</a>
                  <button type="button" className="btn ghost sm" onClick={() => removeContact(c)}>{tx("Remove", "সরান")}</button>
                </div>
              </li>
            ))}
            {contacts.length === 0 && (
              <li><span className="small">{tx("No numbers yet. Add one below.", "এখনো কোনো নম্বর নেই। নিচে একটি যোগ করুন।")}</span></li>
            )}
          </ul>
          <form className="card stack" style={{ marginTop: 12 }} onSubmit={addContact}>
            <h3>{tx("Add on-call number", "অন-কল নম্বর যোগ করুন")}</h3>
            <div className="grid three">
              <input className="input" placeholder={tx("Role (e.g. UMCH blood bank)", "ভূমিকা (যেমন UMCH ব্লাড ব্যাংক)")} value={role} onChange={(e) => setRole(e.target.value)} required />
              <input className="input" placeholder={tx("Name", "নাম")} value={contactName} onChange={(e) => setContactName(e.target.value)} required />
              <input className="input tabular" placeholder={tx("Phone number", "ফোন নম্বর")} value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} required />
            </div>
            <div>
              <button type="submit" className="btn sm" disabled={savingContact}>
                {savingContact ? tx("Adding...", "যোগ হচ্ছে...") : tx("Add number", "নম্বর যোগ করুন")}
              </button>
            </div>
          </form>
        </section>
      )}

      {(tab === "all" || tab === "funds") && (
        <section>
          <h2 style={{ marginTop: tab === "all" ? 36 : 0 }}>{tx("Campus Charity Funds", "ক্যাম্পাস চ্যারিটি ফান্ড")}</h2>
          <div className="grid two" style={{ marginTop: 12 }}>
            <div className="card stack">
              <h3>{tx("Fund balances", "ফান্ডের স্থিতি")}</h3>
              {!fundsData || fundsData.funds.length === 0 ? (
                <p className="small">{tx("No charity funds configured.", "কোনো চ্যারিটি ফান্ড সেট করা নেই।")}</p>
              ) : (
                <ul className="divider-list">
                  {fundsData.funds.map((f) => (
                    <li key={f.fund_id} className="spread">
                      <span>
                        <b>{f.name}</b>
                        {f.community && <span className="small" style={{ display: "block" }}>{f.community}</span>}
                      </span>
                      <span className="pill-badge emerald tabular">Tk {f.balance_bdt}</span>
                    </li>
                  ))}
                </ul>
              )}
              <form className="stack" style={{ paddingTop: 12, borderTop: "var(--hairline)" }} onSubmit={contributeFund}>
                <b>{tx("Record contribution", "অনুদান নথিভুক্ত করুন")}</b>
                <div className="row" style={{ gap: 8 }}>
                  <select className="input" style={{ flex: "1 1 140px" }} value={contribFundId} onChange={(e) => setContribFundId(e.target.value)}>
                    {fundsData?.funds.map((f) => <option key={f.fund_id} value={f.fund_id}>{f.name}</option>)}
                  </select>
                  <input className="input tabular" style={{ flex: "0 1 110px" }} type="number" min={1} value={contribAmount} onChange={(e) => setContribAmount(e.target.value)} required />
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <input className="input" style={{ flex: "1 1 180px" }} placeholder={tx("Note (optional)", "নোট (ঐচ্ছিক)")} value={contribNote} onChange={(e) => setContribNote(e.target.value)} />
                  <button type="submit" className="btn sm">{tx("Add funds", "ফান্ড যোগ করুন")}</button>
                </div>
              </form>
            </div>

            <div className="card stack">
              <h3>{tx("Sponsor a mission fare", "মিশনের ভাড়া বহন করুন")}</h3>
              <p className="small">
                {tx("Cover an unpaid rider escort fare directly from a campus charity fund.", "সরাসরি ক্যাম্পাস চ্যারিটি ফান্ড থেকে বকেয়া রাইডার ভাড়া মিটিয়ে দিন।")}
              </p>
              <form className="stack" onSubmit={sponsorMission}>
                <div className="row" style={{ gap: 8 }}>
                  <input
                    className="input tabular"
                    style={{ flex: "1 1 120px" }}
                    type="number"
                    placeholder={tx("Mission ID", "মিশন আইডি")}
                    value={sponsorMissionId}
                    onChange={(e) => setSponsorMissionId(e.target.value)}
                    required
                  />
                  <select className="input" style={{ flex: "1 1 160px" }} value={sponsorFundId} onChange={(e) => setSponsorFundId(e.target.value)}>
                    {fundsData?.funds.map((f) => <option key={f.fund_id} value={f.fund_id}>{f.name} (Tk {f.balance_bdt})</option>)}
                  </select>
                </div>
                <div>
                  <button type="submit" className="btn sm">{tx("Sponsor fare", "ভাড়া বহন করুন")}</button>
                </div>
              </form>
              {fundsData && fundsData.ledger.length > 0 && (
                <div style={{ paddingTop: 12, borderTop: "var(--hairline)" }}>
                  <b className="small">{tx("Recent ledger", "সাম্প্রতিক হিসাব")}</b>
                  <ul className="divider-list" style={{ marginTop: 8 }}>
                    {fundsData.ledger.slice(0, 5).map((l) => (
                      <li key={l.entry_id} className="spread">
                        <span className="small">{l.fund} - {l.entry_type}{l.mission_id ? ` (#${l.mission_id})` : ""}</span>
                        <span className="small tabular" style={{ fontWeight: 700 }}>Tk {l.amount_bdt}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          <h2 style={{ marginTop: 36 }}>{tx("Thalassemia Recurring Cohorts", "থ্যালাসেমিয়া নিয়মিত দল")}</h2>
          <p className="small">
            {tx(
              "Staggered 21 to 30 day recurring transfusions paired with up to 4 compatible donors.",
              "২১ থেকে ৩০ দিনের ব্যবধানে নিয়মিত রক্তদান, সাথে সর্বোচ্চ ৪ জন উপযুক্ত ডোনার।",
            )}
          </p>
          <div className="grid two" style={{ marginTop: 12 }}>
            <div className="card stack">
              <h3>{tx("Active cohorts", "সক্রিয় দল")} ({cohorts.length})</h3>
              {cohorts.length === 0 ? (
                <p className="small">{tx("No cohorts scheduled yet.", "এখনো কোনো দল নির্ধারিত হয়নি।")}</p>
              ) : (
                <ul className="divider-list">
                  {cohorts.map((c) => (
                    <li key={c.cohort_id} className="stack" style={{ gap: 6 }}>
                      <div className="spread">
                        <span>
                          <b>{c.patient_name} ({c.blood_group} {componentLabelLang(c.component, lang)})</b>
                          <span className="small tabular" style={{ display: "block" }}>
                            {c.hospital}{c.patient_uhid ? ` - UHID ${c.patient_uhid}` : ""} -{" "}
                            {tx(`every ${c.interval_days}d`, `প্রতি ${c.interval_days} দিনে`)} - {tx("due", "প্রয়োজন")} {c.next_due_date}
                          </span>
                        </span>
                        <button
                          type="button"
                          className="btn sm"
                          onClick={() =>
                            call(
                              `/api/ops/cohorts/${c.cohort_id}/schedule`,
                              {},
                              tx(
                                `Scheduled the next transfusion for ${c.patient_name}.`,
                                `${c.patient_name}-এর পরবর্তী রক্তদান নির্ধারিত হয়েছে।`,
                              ),
                            )
                          }
                        >
                          {tx("Schedule next", "পরবর্তী নির্ধারণ")}
                        </button>
                      </div>
                      {c.donors.length > 0 && (
                        <div className="row" style={{ gap: 6 }}>
                          {c.donors.map((d) => (
                            <span key={d.donor_id} className={`pill-badge ${d.is_available ? "emerald" : ""}`}>
                              #{d.slot_order} {d.first_name} ({d.blood_group})
                            </span>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <form className="card stack" onSubmit={createCohort}>
              <h3>{tx("Add recurring cohort", "নতুন নিয়মিত দল")}</h3>
              <div className="grid two">
                <input className="input" placeholder={tx("Patient name", "রোগীর নাম")} value={cohortName} onChange={(e) => setCohortName(e.target.value)} required />
                <input className="input tabular" placeholder={tx("Patient phone", "রোগীর ফোন")} value={cohortPhone} onChange={(e) => setCohortPhone(e.target.value)} required />
              </div>
              <div className="grid two">
                <select className="input" value={cohortHospitalId} onChange={(e) => setCohortHospitalId(e.target.value)} required>
                  {hospitals.map((h) => <option key={h.hospital_id} value={h.hospital_id}>{h.name}</option>)}
                </select>
                <input className="input tabular" placeholder={tx("Patient UHID (optional)", "রোগীর UHID (ঐচ্ছিক)")} value={cohortUhid} onChange={(e) => setCohortUhid(e.target.value)} />
              </div>
              <div className="grid three">
                <select className="input" value={cohortGroup} onChange={(e) => setCohortGroup(e.target.value)}>
                  {GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
                <select className="input" value={cohortComponent} onChange={(e) => setCohortComponent(e.target.value)}>
                  {COMPONENTS.map((c) => <option key={c.value} value={c.value}>{c.short}</option>)}
                </select>
                <input className="input tabular" type="number" min={21} max={30} value={cohortInterval} onChange={(e) => setCohortInterval(e.target.value)} title={tx("Interval days (21-30)", "ব্যবধান দিন (২১-৩০)")} />
              </div>
              <div className="grid two">
                <input className="input tabular" type="date" value={cohortDue} onChange={(e) => setCohortDue(e.target.value)} />
                <input className="input tabular" placeholder={tx("Donor IDs (comma-separated, max 4)", "ডোনার আইডি (কমা দিয়ে, সর্বোচ্চ ৪)")} value={cohortDonorIds} onChange={(e) => setCohortDonorIds(e.target.value)} />
              </div>
              <div>
                <button type="submit" className="btn sm">{tx("Create cohort", "দল তৈরি করুন")}</button>
              </div>
            </form>
          </div>
        </section>
      )}

      {(tab === "all" || tab === "reports") && (
        <section>
          <h2 style={{ marginTop: tab === "all" ? 36 : 0 }}>{tx("The five reports", "পাঁচটি রিপোর্ট")}</h2>
          {REPORTS_META.map(([key, title, hint]) => (
            <section className="card stack" key={key} style={{ marginTop: 16 }}>
              <h3>{lang === "bn" ? REPORTS_BN[key].title : title}</h3>
              <Table rows={reports?.[key] ?? []} />
              <p className="small" style={{ borderTop: "var(--hairline)", paddingTop: 10 }}>
                {lang === "bn" ? REPORTS_BN[key].hint : hint}
              </p>
            </section>
          ))}
        </section>
      )}
    </>
  );
}
