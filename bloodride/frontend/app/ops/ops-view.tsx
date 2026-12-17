"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import SignIn from "@/components/sign-in";
import {
  get,
  getMe,
  post,
  type Hospital,
  type Me,
  type OpsAttentionItem,
  type OpsCharityFundsResponse,
  type OpsCohort,
  type OpsTeleRecruitResponse,
} from "@/lib/api";
import { errorText, useLang } from "@/lib/i18n";
import AttentionTab from "./attention-tab";
import CallsTab from "./calls-tab";
import FundsCohortsTab from "./funds-cohorts-tab";
import LiveTab from "./live-tab";
import ReportsTab from "./reports-tab";
import type { Contact, Mission, OpsTab, Relay, Reports } from "./types";

export default function OpsView() {
  const { lang, tx } = useLang();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [tab, setTab] = useState<OpsTab>("all");
  const [attention, setAttention] = useState<{ count: number; items: OpsAttentionItem[] } | null>(null);
  const [live, setLive] = useState<Mission[]>([]);
  const [reports, setReports] = useState<Reports | null>(null);
  const [calls, setCalls] = useState<Relay[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [teleRecruit, setTeleRecruit] = useState<OpsTeleRecruitResponse | null>(null);
  const [fundsData, setFundsData] = useState<OpsCharityFundsResponse | null>(null);
  const [cohorts, setCohorts] = useState<OpsCohort[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const loadMe = useCallback(() => { getMe().then(setMe).catch(() => setMe(null)); }, []);
  const load = useCallback(() => {
    get<{ count: number; items: OpsAttentionItem[] }>("/api/ops/attention").then(setAttention).catch(() => {});
    get<Mission[]>("/api/ops/live").then(setLive).catch(() => {});
    get<Reports>("/api/ops/reports").then(setReports).catch(() => {});
    get<Relay[]>("/api/ops/calls").then(setCalls).catch(() => {});
    get<Contact[]>("/api/ops/contacts").then(setContacts).catch(() => {});
    get<OpsTeleRecruitResponse>("/api/ops/tele-recruit").then(setTeleRecruit).catch(() => {});
    get<OpsCharityFundsResponse>("/api/ops/funds").then(setFundsData).catch(() => {});
    get<OpsCohort[]>("/api/ops/cohorts").then(setCohorts).catch(() => {});
    get<Hospital[]>("/api/hospitals").then(setHospitals).catch(() => {});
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

  async function resolveAttention(kind: string, id: number) {
    await call(
      `/api/ops/attention/${kind}/${id}/ack`,
      {},
      tx("Marked as handled.", "সম্পন্ন হিসেবে চিহ্নিত হয়েছে।"),
    );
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
        <AttentionTab attention={attention} hospitals={hospitals} call={call} onResolve={resolveAttention} />
      )}
      {(tab === "all" || tab === "calls") && (
        <CallsTab calls={calls} teleRecruit={teleRecruit} topMargin={tab === "all" ? 36 : 0} call={call} />
      )}
      {(tab === "all" || tab === "flight") && (
        <LiveTab
          live={live}
          contacts={contacts}
          topMargin={tab === "all" ? 36 : 0}
          onReload={load}
          onStatus={(n, e) => {
            setNote(n);
            setError(e);
          }}
        />
      )}
      {(tab === "all" || tab === "funds") && (
        <FundsCohortsTab
          fundsData={fundsData}
          cohorts={cohorts}
          hospitals={hospitals}
          topMargin={tab === "all" ? 36 : 0}
          call={call}
        />
      )}
      {(tab === "all" || tab === "reports") && (
        <ReportsTab reports={reports} topMargin={tab === "all" ? 36 : 0} />
      )}
    </>
  );
}
