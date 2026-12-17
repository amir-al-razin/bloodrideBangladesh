"use client";

import Link from "next/link";
import { useState } from "react";
import { when } from "@/lib/api";
import { enumLabel, useLang } from "@/lib/i18n";
import { enablePush, pushNote } from "@/lib/push";
import { ANSWER, pick, type Alert } from "./types";

export function PushPrompt({ onOn }: { onOn: () => void }) {
  const { tx } = useLang();
  const [msg, setMsg] = useState("");
  return (
    <div className="banner ochre">
      <div>
        <b>{tx("Turn on browser notifications", "ব্রাউজার নোটিফিকেশন চালু করুন")}</b>
        <span className="small" style={{ display: "block" }}>
          {tx("Hear about nearby requests even when this page is closed.", "এই পেজ বন্ধ থাকলেও আশেপাশের অনুরোধের খবর পাবেন।")}
        </span>
        {msg && <p className="small" style={{ marginTop: 6 }}>{msg}</p>}
      </div>
      <button
        className="btn sm"
        type="button"
        onClick={async () => {
          const r = await enablePush();
          setMsg(pushNote(r, tx));
          if (r.ok) onOn();
        }}
      >
        {tx("Turn on", "চালু করুন")}
      </button>
    </div>
  );
}

export default function AlertsList({ alerts }: { alerts: Alert[] }) {
  const { lang, tx } = useLang();
  if (alerts.length === 0) {
    return (
      <section aria-labelledby="donor-alerts">
        <h2 id="donor-alerts">{tx("Requests for you", "আপনার জন্য অনুরোধ")}</h2>
        <p className="small" style={{ marginTop: 8 }}>
          {tx(
            "No requests yet. When a hospital near you needs your blood group, it appears here and on your phone.",
            "এখনো কোনো অনুরোধ নেই। কাছের কোনো হাসপাতালে আপনার গ্রুপের রক্ত দরকার হলে এখানে ও ফোনে জানানো হবে।",
          )}
        </p>
      </section>
    );
  }
  return (
    <section aria-labelledby="donor-alerts">
      <div className="spread">
        <h2 id="donor-alerts">{tx("Requests for you", "আপনার জন্য অনুরোধ")}</h2>
        <span className="pill-badge">{tx(`${alerts.length} total`, `মোট ${alerts.length}`)}</span>
      </div>
      <ul className="divider-list" style={{ marginTop: 4 }}>
        {alerts.map((a) => {
          const closed = !["open", "searching"].includes(a.request_status);
          const [label, tone] = closed && a.response === "pending"
            ? [tx("Closed", "বন্ধ"), ""]
            : pick(ANSWER[a.response], lang);
          return (
            <li key={a.request_id} className="spread">
              <span className="row nowrap">
                <span className="group-badge sm">{a.blood_group}</span>
                <span>
                  <b>{a.hospital}</b>
                  <span className="small tabular" style={{ display: "block" }}>
                    {tx(`${a.distance_km} km from you`, `আপনার থেকে ${a.distance_km} কিমি`)} - {enumLabel("urgency", a.urgency, lang)} - {when(a.sent_at, lang)}
                  </span>
                </span>
              </span>
              <span className="row">
                <span className={`pill-badge ${tone}`}>{label}</span>
                <Link
                  className={`btn sm ${a.response === "pending" && !closed ? "red" : "ghost"}`}
                  href={`/alert/${a.request_id}`}
                >
                  {a.response === "pending" && !closed ? tx("Answer", "উত্তর দিন") : tx("View", "দেখুন")}
                </Link>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
