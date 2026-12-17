"use client";

import { useState } from "react";
import { post, when } from "@/lib/api";
import { errorText, useLang } from "@/lib/i18n";
import type { CertificateRow, History } from "./types";

export function CheckInBanner({ cert, onDone }: { cert: CertificateRow; onDone: () => void }) {
  const { lang, tx } = useLang();
  const donatedOn = when(cert.donated_on, lang, { dateOnly: true });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function submit(feeling: "fine" | "unwell") {
    setBusy(true);
    setMsg("");
    try {
      await post(`/api/me/check-in/${cert.donation_id}`, { feeling });
      setMsg(
        feeling === "unwell"
          ? tx("Thank you. Our ops team will call you shortly to check on you.", "ধন্যবাদ। আমাদের অপস টিম কিছুক্ষণের মধ্যেই আপনাকে ফোন করে খোঁজ নেবে।")
          : tx("Glad to hear you are feeling well. Thank you for donating.", "ভালো আছেন জেনে ভালো লাগল। রক্ত দেওয়ার জন্য ধন্যবাদ।")
      );
      onDone();
    } catch (e) {
      setMsg(errorText(e, lang));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="banner cobalt">
      <div>
        <b>{tx(`Next-day check-in: ${cert.hospital}`, `পরদিনের খোঁজ: ${cert.hospital}`)}</b>
        <span className="small tabular" style={{ display: "block" }}>
          {tx(
            `How are you feeling after your donation on ${donatedOn}?`,
            `${donatedOn} রক্তদানের পর এখন কেমন আছেন?`,
          )}
        </span>
        {msg && <span className="small" style={{ display: "block", marginTop: 4 }}>{msg}</span>}
      </div>
      <div className="row">
        <button className="btn sm" type="button" disabled={busy} onClick={() => submit("fine")}>{tx("Fine", "ভালো আছি")}</button>
        <button className="btn red sm" type="button" disabled={busy} onClick={() => submit("unwell")}>{tx("Unwell", "শরীর খারাপ")}</button>
      </div>
    </div>
  );
}

export default function HistoryTab({ history, certs, onChange }: {
  history: History | null;
  certs: CertificateRow[];
  onChange: () => void;
}) {
  const { lang, tx } = useLang();
  const [date, setDate] = useState("");
  const [msg, setMsg] = useState("");
  const [checkInMsg, setCheckInMsg] = useState("");

  async function report(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    try {
      await post("/api/me/donations", { donated_on: date });
      setMsg(tx("Saved. Your recovery rest window starts from that date.", "সংরক্ষিত হয়েছে। ওই তারিখ থেকেই আপনার বিশ্রামের সময় গণনা হবে।"));
      setDate("");
      onChange();
    } catch (err) {
      setMsg(errorText(err, lang));
    }
  }

  async function sendCheckIn(donationId: number, feeling: "fine" | "unwell") {
    setCheckInMsg("");
    try {
      await post(`/api/me/check-in/${donationId}`, { feeling });
      setCheckInMsg(
        feeling === "unwell"
          ? tx("Recorded. Our ops team will reach out to you by phone.", "জমা হয়েছে। আমাদের অপস টিম ফোনে যোগাযোগ করবে।")
          : tx("Recorded. Thank you for checking in.", "জমা হয়েছে। খোঁজ নেওয়ার জন্য ধন্যবাদ।")
      );
      onChange();
    } catch (err) {
      setCheckInMsg(errorText(err, lang));
    }
  }

  return (
    <div className="stack">
      <section className="card">
        <h2>{tx("Donations & certificates", "রক্তদান ও সনদ")}</h2>
        {checkInMsg && <p className="notice ok" style={{ marginTop: 10 }}>{checkInMsg}</p>}
        {history && history.donations.length === 0 && (
          <p className="small" style={{ marginTop: 8 }}>{tx("None recorded yet.", "এখনো কিছু নথিভুক্ত হয়নি।")}</p>
        )}
        <ul className="divider-list" style={{ marginTop: 12 }}>
          {history?.donations.map((d) => {
            const cert = certs.find((c) => c.donation_id === d.donation_id);
            return (
              <li key={d.donation_id} className="spread">
                <span>
                  <b className="tabular">
                    {when(d.donated_on, lang, { dateOnly: true, withYear: true })}
                  </b>
                  <span className="small" style={{ display: "block" }}>
                    {d.source === "bloodride"
                      ? tx(`Through BloodRide - ${d.hospital}`, `BloodRide-এর মাধ্যমে - ${d.hospital}`)
                      : tx("Reported by you", "আপনি নিজে জানিয়েছেন")}
                    {cert?.check_in_feeling
                      ? ` - ${tx("Check-in", "খোঁজ")}: ${cert.check_in_feeling === "unwell" ? tx("unwell", "শরীর খারাপ") : tx("fine", "ভালো")}`
                      : ""}
                  </span>
                </span>
                {d.source === "bloodride" && (
                  <span className="row">
                    {cert && !cert.check_in_feeling && (
                      <>
                        <button className="btn ghost sm" type="button" onClick={() => sendCheckIn(d.donation_id, "fine")}>{tx("Fine", "ভালো আছি")}</button>
                        <button className="btn red sm" type="button" onClick={() => sendCheckIn(d.donation_id, "unwell")}>{tx("Unwell", "শরীর খারাপ")}</button>
                      </>
                    )}
                    <a className="btn ghost sm" href={`/certificate/${d.donation_id}`}>{tx("Certificate", "সনদ")}</a>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <form className="card" onSubmit={report}>
        <h2>{tx("Donated somewhere else?", "অন্য কোথাও রক্ত দিয়েছেন?")}</h2>
        <p className="small" style={{ marginTop: 4 }}>
          {tx(
            "Tell us the date so we do not alert you during your 90-day (male) or 120-day (female) rest period.",
            "তারিখটি জানান, যাতে ৯০ দিনের (পুরুষ) বা ১২০ দিনের (মহিলা) বিশ্রামের সময় আমরা অ্যালার্ট না পাঠাই।",
          )}
        </p>
        <div className="row" style={{ marginTop: 14 }}>
          <input
            className="input tabular"
            style={{ flex: "1 1 200px" }}
            type="date"
            required
            value={date}
            max={new Date().toISOString().slice(0, 10)}
            onChange={(e) => setDate(e.target.value)}
          />
          <button className="btn" type="submit">{tx("Save", "সংরক্ষণ")}</button>
        </div>
        {msg && <p className="small" style={{ marginTop: 10 }}>{msg}</p>}
      </form>
    </div>
  );
}
