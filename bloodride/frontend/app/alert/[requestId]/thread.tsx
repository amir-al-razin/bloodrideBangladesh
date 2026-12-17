"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, get, post } from "@/lib/api";
import { errorText, useLang } from "@/lib/i18n";

// The masked thread, donor side. No phone number is ever allowed in chat (BR045).
type Message = { message_id: number; from_role: "family" | "donor"; full_name: string; body: string; created_at: string };

export default function Thread({ requestId, closed = false }: { requestId: number; closed?: boolean }) {
  const { lang, tx } = useLang();
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  // A failed thread load used to look exactly like an empty thread (audit 10B P3-3). The reader is
  // told the messages could not be fetched, in their own language, with a way to try again.
  const [loadError, setLoadError] = useState("");

  const load = useCallback(() => {
    get<Message[]>(`/api/alerts/${requestId}/messages`)
      .then((rows) => {
        setMessages(rows);
        setLoadError("");
      })
      .catch((e) => setLoadError(errorText(e, lang)));
  }, [requestId, lang]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 8000);
    return () => clearInterval(timer);
  }, [load]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setError("");
    setSending(true);
    try {
      await post(`/api/alerts/${requestId}/messages`, { body: text });
      setText("");
      load();
    } catch (err) {
      if (err instanceof ApiError && err.code === "phone_in_message") {
        setError(
          tx(
            "Phone numbers are blocked in masked chat (BR045). Use the Ask us to call button and ops will relay the call.",
            "মাস্কড চ্যাটে ফোন নম্বর বন্ধ (BR045)। \u2018আমাদের কল করতে বলুন\u2019 বোতাম চাপুন, অপস কল যোগ করে দেবে।",
          ),
        );
      } else {
        setError(errorText(err, lang));
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="stack" aria-labelledby="masked-thread">
      <div className="spread">
        <h2 id="masked-thread">{tx("Messages with the family", "পরিবারের সঙ্গে বার্তা")}</h2>
        <span className="pill-badge">{tx("Masked chat - phone numbers blocked", "মাস্কড চ্যাট - ফোন নম্বর বন্ধ")}</span>
      </div>

      {loadError && (
        <p className="notice warn" role="alert">
          {loadError}{" "}
          <button type="button" className="linklike" onClick={load}>
            {tx("Try again", "আবার চেষ্টা করুন")}
          </button>
        </p>
      )}
      {messages.length === 0 && !loadError ? (
        <p className="small">{tx("Nothing yet. You can let the family know you are on your way.", "এখনো কোনো বার্তা নেই। পরিবারকে জানাতে পারেন আপনি পথে আছেন।")}</p>
      ) : (
        <ul className="divider-list">
          {messages.map((m) => (
            <li key={m.message_id}>
              <div className="spread">
                <span className={`pill-badge ${m.from_role === "donor" ? "ink" : "cobalt"}`}>
                  {m.from_role === "donor" ? tx("You", "আপনি") : tx("The family", "পরিবার")}
                </span>
                <span className="small tabular">
                  {new Date(m.created_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
              <p style={{ marginTop: 6 }}>{m.body}</p>
            </li>
          ))}
        </ul>
      )}

      {closed ? (
        <p className="small">{tx("This thread is closed now that the mission is finished.", "মিশন শেষ হওয়ায় এই চ্যাট বন্ধ হয়ে গেছে।")}</p>
      ) : (
        <form onSubmit={send} className="row" style={{ gap: 8 }}>
          <input
            className="input"
            style={{ flex: "1 1 200px" }}
            value={text}
            maxLength={500}
            aria-label={tx("Message to the family", "পরিবারকে বার্তা")}
            placeholder={tx("On my way, five minutes", "পথে আছি, পাঁচ মিনিট")}
            onChange={(e) => {
              setText(e.target.value);
              if (error) setError("");
            }}
          />
          <button className="btn" type="submit" disabled={!text.trim() || sending}>
            {sending ? tx("Sending...", "পাঠানো হচ্ছে...") : tx("Send", "পাঠান")}
          </button>
        </form>
      )}

      {error && (
        <p className="small" role="alert" style={{ color: "var(--crimson)", fontWeight: 600 }}>{error}</p>
      )}
    </section>
  );
}
