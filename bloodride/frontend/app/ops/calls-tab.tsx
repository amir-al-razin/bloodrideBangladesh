"use client";

import { when, type OpsTeleRecruitResponse } from "@/lib/api";
import { componentLabelLang, enumLabel, useLang } from "@/lib/i18n";
import type { OpsCallFn, Relay } from "./types";

export default function CallsTab({
  calls,
  teleRecruit,
  topMargin,
  call,
}: {
  calls: Relay[];
  teleRecruit: OpsTeleRecruitResponse | null;
  topMargin?: number;
  call: OpsCallFn;
}) {
  const { lang, tx } = useLang();

  return (
    <section>
      <h2 style={{ marginTop: topMargin ?? 0 }}>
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
  );
}
