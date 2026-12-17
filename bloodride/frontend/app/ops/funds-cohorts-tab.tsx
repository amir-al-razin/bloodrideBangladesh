"use client";

import { useState } from "react";
import {
  COMPONENTS,
  GROUPS,
  type Hospital,
  type OpsCharityFundsResponse,
  type OpsCohort,
} from "@/lib/api";
import { componentLabelLang, useLang } from "@/lib/i18n";
import type { OpsCallFn } from "./types";

export default function FundsCohortsTab({
  fundsData,
  cohorts,
  hospitals,
  topMargin,
  call,
}: {
  fundsData: OpsCharityFundsResponse | null;
  cohorts: OpsCohort[];
  hospitals: Hospital[];
  topMargin?: number;
  call: OpsCallFn;
}) {
  const { lang, tx } = useLang();

  const [contribFundId, setContribFundId] = useState<string>("");
  const [contribAmount, setContribAmount] = useState<string>("500");
  const [contribNote, setContribNote] = useState<string>("");
  const [sponsorRequestId, setSponsorRequestId] = useState<string>("");
  const [sponsorFundId, setSponsorFundId] = useState<string>("");

  const [cohortName, setCohortName] = useState("");
  const [cohortPhone, setCohortPhone] = useState("");
  const [cohortUhid, setCohortUhid] = useState("");
  const [cohortHospitalId, setCohortHospitalId] = useState("");
  const [cohortGroup, setCohortGroup] = useState("B+");
  const [cohortComponent, setCohortComponent] = useState("rcc");
  const [cohortInterval, setCohortInterval] = useState("21");
  const [cohortDue, setCohortDue] = useState("");
  const [cohortDonorIds, setCohortDonorIds] = useState("");

  const activeContribFundId = contribFundId || (fundsData?.funds[0] ? String(fundsData.funds[0].fund_id) : "");
  const activeSponsorFundId = sponsorFundId || (fundsData?.funds[0] ? String(fundsData.funds[0].fund_id) : "");
  const activeCohortHospitalId = cohortHospitalId || (hospitals[0] ? String(hospitals[0].hospital_id) : "");

  async function contributeFund(e: React.FormEvent) {
    e.preventDefault();
    if (!activeContribFundId) return;
    await call(
      `/api/ops/funds/${activeContribFundId}/contribute`,
      { amount_bdt: Number(contribAmount), note: contribNote || undefined },
      tx("Charity fund contribution recorded.", "চ্যারিটি ফান্ডে অনুদান নথিভুক্ত হয়েছে।"),
    );
    setContribNote("");
  }

  async function sponsorRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!sponsorRequestId || !activeSponsorFundId) return;
    await call(
      `/api/ops/requests/${sponsorRequestId}/sponsor-fare`,
      { fund_id: Number(activeSponsorFundId) },
      tx(
        `Sponsored request #${sponsorRequestId} from the charity fund.`,
        `চ্যারিটি ফান্ড থেকে আবেদন #${sponsorRequestId}-এর ভাড়া বহন করা হয়েছে।`,
      ),
    );
    setSponsorRequestId("");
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
        hospital_id: Number(activeCohortHospitalId),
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

  return (
    <section>
      <h2 style={{ marginTop: topMargin ?? 0 }}>{tx("Campus Charity Funds", "ক্যাম্পাস চ্যারিটি ফান্ড")}</h2>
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
              <select className="input" style={{ flex: "1 1 140px" }} value={activeContribFundId} onChange={(e) => setContribFundId(e.target.value)}>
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
          <h3>{tx("Sponsor a request fare", "আবেদনের ভাড়া বহন করুন")}</h3>
          <p className="small">
            {tx("Cover an unpaid rider escort fare directly from a campus charity fund.", "সরাসরি ক্যাম্পাস চ্যারিটি ফান্ড থেকে বকেয়া রাইডার ভাড়া মিটিয়ে দিন।")}
          </p>
          <form className="stack" onSubmit={sponsorRequest}>
            <div className="row" style={{ gap: 8 }}>
              <input
                className="input tabular"
                style={{ flex: "1 1 120px" }}
                type="number"
                placeholder={tx("Request ID", "আবেদন আইডি")}
                value={sponsorRequestId}
                onChange={(e) => setSponsorRequestId(e.target.value)}
                required
              />
              <select className="input" style={{ flex: "1 1 160px" }} value={activeSponsorFundId} onChange={(e) => setSponsorFundId(e.target.value)}>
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
            <select className="input" value={activeCohortHospitalId} onChange={(e) => setCohortHospitalId(e.target.value)} required>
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
  );
}
