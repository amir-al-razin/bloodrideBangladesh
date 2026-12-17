"use client";

import { useCallback, useEffect, useState } from "react";
import { get, post } from "@/lib/api";
import { useLang, errorText } from "@/lib/i18n";

// The masked thread on the family's page. Nobody sees a phone number.

type Message = { message_id: number; from_role: "family" | "donor"; full_name: string; body: string; created_at: string };

export default function Thread({
  token,
  closed = false,
  donors = [],
}: {
  token: string;
  closed?: boolean;
  donors?: { mission_id: number; donor: string }[];
}) {
  const { lang, tx } = useLang();
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [reportNotice, setReportNotice] = useState("");
  const [asked, setAsked] = useState(false);
  const [selectedMissionId, setSelectedMissionId] = useState<string>(() =>
    donors[0]?.mission_id ? String(donors[0].mission_id) : "",
  );

  const load = useCallback(() => {
    get<Message[]>(`/api/track/${token}/messages`)
      .then((rows) => {
        setMessages(rows);
        setLoadError("");
      })
      .catch((err) => setLoadError(errorText(err, lang)));
  }, [token, lang]);

  useEffect(() => {
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [load]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError("");
    try {
      await post(`/api/track/${token}/messages`, { body: text });
      setText("");
      load();
    } catch (err) {
      setError(errorText(err, lang));
    } finally {
      setBusy(false);
    }
  }

  const activeMissionId = selectedMissionId || (donors[0]?.mission_id ? String(donors[0].mission_id) : "");

  return (
    <section className="card" style={{ marginTop: 20 }}>
      <div className="spread" style={{ marginBottom: 10 }}>
        <h2>{tx("Message the donor", "রক্তদাতাকে বার্তা পাঠান")}</h2>
        <span className="small">{tx("No phone numbers. Masked chat closes when the donation is done.", "ফোন নম্বর লেখা নিষেধ। রক্তদান শেষ হলে চ্যাট বন্ধ হয়ে যাবে।")}</span>
      </div>

      {loadError && <p className="notice warn" role="alert">{loadError}</p>}

      {messages.length === 0 && !loadError && (
        <p className="small">
          {tx(
            "Nothing yet. Say who you are and where to meet, for example \u201cI am the patient\u2019s brother, waiting at the blood bank counter\u201d.",
            "এখনো কোনো বার্তা নেই। আপনি কে এবং কোথায় আছেন লিখুন, যেমন \u201cআমি রোগীর ভাই, ব্লাড ব্যাংক কাউন্টারে অপেক্ষা করছি\u201d।",
          )}
        </p>
      )}

      <ul style={{ listStyle: "none", padding: 0, display: "grid", gap: 10, marginTop: 12 }}>
        {messages.map((m) => (
          <li
            key={m.message_id}
            style={{
              padding: "12px 14px",
              background: m.from_role === "family" ? "#ffffff" : "var(--emerald-tint)",
              borderRadius: 12,
            }}
          >
            <span className="small tabular" style={{ display: "block", fontWeight: 600 }}>
              {m.from_role === "family" ? tx("You", "আপনি") : m.full_name} - {new Date(m.created_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
            </span>
            <div style={{ marginTop: 2 }}>{m.body}</div>
          </li>
        ))}
      </ul>

      <div className="spread" style={{ marginTop: 16, paddingTop: 14, borderTop: "var(--hairline)", gap: 10 }}>
        <span className="small">{tx("Prefer a phone call? Press once. Our Ops team rings you and the donor, and joins the call.", "ফোনে কথা বলতে চান? একবার চাপুন। আমাদের অপস টিম আপনাকে ও রক্তদাতাকে ফোন করে কলে যুক্ত হবে।")}</span>
        <button
          type="button"
          className="btn ghost sm"
          onClick={async () => {
            setError("");
            try {
              await post(`/api/track/${token}/call-me`, {});
              setAsked(true);
            } catch (err) {
              setError(errorText(err, lang));
            }
          }}
          disabled={asked}
        >
          {asked ? tx("Ops call requested", "অপস কলের অনুরোধ পাঠানো") : tx("Please have BloodRide call me", "BloodRide টিমকে কল করতে বলুন")}
        </button>
      </div>

      {!closed && (
        <div className="spread" style={{ marginTop: 12, gap: 8 }}>
          <span className="small">{tx("If a donor pressures you for money or behaves badly, tell us.", "কোনো রক্তদাতা টাকা চাপ দেয় বা খারাপ ব্যবহার করে থাকলে আমাদের জানান।")}</span>
          <div className="row" style={{ gap: 8 }}>
            {donors.length > 1 && (
              <select
                className="input"
                aria-label={tx("Select donor to report", "অভিযোগের জন্য রক্তদাতা বাছুন")}
                style={{ width: "auto", minWidth: 130 }}
                value={activeMissionId}
                onChange={(e) => setSelectedMissionId(e.target.value)}
              >
                {donors.map((d) => (
                  <option key={d.mission_id} value={d.mission_id}>{d.donor}</option>
                ))}
              </select>
            )}
            <select
              className="input"
              aria-label={tx("Report donor reason", "অভিযোগের কারণ")}
              style={{ width: "auto", minWidth: 205 }}
              defaultValue=""
              onChange={async (e) => {
                if (!e.target.value) return;
                setError("");
                setReportNotice("");
                try {
                  await post(`/api/track/${token}/report`, {
                    reason: e.target.value,
                    ...(activeMissionId ? { mission_id: Number(activeMissionId) } : {}),
                  });
                  setReportNotice(
                    tx(
                      "Report recorded. Two independent reports block that account.",
                      "অভিযোগ জমা হয়েছে। পরপর দুটি অভিযোগ এলে ওই অ্যাকাউন্ট বন্ধ হয়ে যাবে।",
                    ),
                  );
                } catch (err) {
                  setError(errorText(err, lang));
                }
                e.target.value = "";
              }}
            >
              <option value="">{tx("Report the donor...", "রক্তদাতার বিরুদ্ধে অভিযোগ...")}</option>
              <option value="pressure">{tx("Asked for money", "টাকা চেয়েছে")}</option>
              <option value="offensive">{tx("Rude or threatening", "খারাপ বা হুমকির ব্যবহার")}</option>
              <option value="spam">{tx("Never turned up", "আসেননি")}</option>
              <option value="other">{tx("Something else", "অন্য কিছু")}</option>
            </select>
          </div>
        </div>
      )}

      {reportNotice && <p className="notice warn" style={{ marginTop: 10 }} role="status">{reportNotice}</p>}

      {!closed && (
        <form onSubmit={send} className="row" style={{ gap: 8, marginTop: 12 }}>
          <input
            className="input"
            style={{ flex: "1 1 220px" }}
            value={text}
            maxLength={500}
            placeholder={tx("Write a short message (no phone numbers)", "ছোট বার্তা লিখুন (ফোন নম্বর নয়)")}
            onChange={(e) => {
              setText(e.target.value);
              if (error) setError("");
            }}
          />
          <button className="btn" disabled={busy || !text.trim()}>{tx("Send", "পাঠান")}</button>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
