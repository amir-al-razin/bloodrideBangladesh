"use client";

import { when, type Me, type StaffDecided } from "@/lib/api";
import { componentLabelLang, enumLabel, requestModeLabelLang, useLang } from "@/lib/i18n";

type Props = {
  me: Me;
  recent: StaffDecided[];
  busy: number | null;
  onWidenSearch: (r: StaffDecided) => Promise<void>;
  onCancelRequest: (r: StaffDecided) => Promise<void>;
};

export default function RecentTab({ me, recent, busy, onWidenSearch, onCancelRequest }: Props) {
  const { lang, tx } = useLang();
  const cLabel = (value: string | null | undefined) => componentLabelLang(value, lang);
  const mLabel = (value: string | null | undefined) => requestModeLabelLang(value, lang);

  return (
    <section>
      <h2>{tx("Decided in the last 48 hours", "গত ৪৮ ঘণ্টার সিদ্ধান্ত")}</h2>
      {recent.length === 0 ? (
        <p className="small" style={{ marginTop: 10 }}>{tx("None yet.", "এখনো কিছু নেই।")}</p>
      ) : (
        <ul className="list card" style={{ marginTop: 14 }}>
          {recent.map((r) => (
            <li key={r.request_id}>
              <span className="row nowrap">
                <span className="group-badge sm">{r.blood_group}</span>
                <span>
                  <b>
                    {r.fulfilled_from_stock_at
                      ? tx("Fulfilled from Shelf Stock", "শেলফ স্টক থেকে পূরণ")
                      : r.slip_status === "rejected"
                        ? tx("Rejected", "বাতিল")
                        : r.status === "filled"
                          ? tx("Donor found", "ডোনার পাওয়া গেছে")
                          : tx(`Searching - ${r.alerted} alerted`, `খোঁজা হচ্ছে - ${r.alerted} জনকে জানানো হয়েছে`)}
                  </b>
                  <span className="small" style={{ display: "block" }}>
                    {cLabel(r.component)} - {mLabel(r.request_mode)}
                    {r.rounds
                      ? ` - ${tx(
                          `Round ${r.rounds}${r.radius_km ? ` (${r.radius_km} km)` : ""}`,
                          `রাউন্ড ${r.rounds}${r.radius_km ? ` (${r.radius_km} কিমি)` : ""}`,
                        )}`
                      : ""}
                  </span>
                  <span className="small" style={{ display: "block" }}>
                    {when(r.reviewed_at || r.approved_at, lang)} {tx("by", "সম্পাদন")} {r.reviewed_by ?? tx("Staff", "স্টাফ")}
                    {r.verifier_role ? ` (${enumLabel("verifier_role", r.verifier_role, lang)})` : ""}
                    {me.account_type === "admin" ? ` - ${r.hospital}` : ""}
                  </span>
                </span>
              </span>
              <div className="row" style={{ gap: 8 }}>
                {r.fulfilled_from_stock_at ? (
                  <span className="pill-badge emerald">{tx("Shelf stock", "শেলফ স্টক")}</span>
                ) : r.slip_status === "rejected" ? (
                  <span className="tag">{tx("Rejected", "বাতিল")}</span>
                ) : r.status === "cancelled" ? (
                  <span className="tag">{tx("Cancelled", "বাতিল")}</span>
                ) : r.accepted > 0 ? (
                  <span className="tag green tabular">
                    {tx(`${r.accepted} of ${r.bags_needed} found`, `${r.bags_needed}টির মধ্যে ${r.accepted}টি পাওয়া গেছে`)}
                  </span>
                ) : (
                  <span className="tag amber">{tx("Searching", "খোঁজা হচ্ছে")}</span>
                )}
                {r.slip_status === "verified" && r.status === "open" && !r.fulfilled_from_stock_at && (
                  <>
                    <button
                      type="button"
                      className="btn ghost sm"
                      disabled={busy === r.request_id}
                      onClick={() => onWidenSearch(r)}
                    >
                      {tx("Alert next ring", "পরবর্তী রিংয়ে অ্যালার্ট")}
                    </button>
                    <button
                      type="button"
                      className="btn ghost sm"
                      disabled={busy === r.request_id}
                      onClick={() => onCancelRequest(r)}
                    >
                      {tx("Cancel request", "আবেদন বাতিল")}
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
