"use client";

import { useCallback, useEffect, useState } from "react";
import { get, post } from "@/lib/api";

// The masked thread on the family's page (phase 1, slice 2).
// Nobody sees a phone number. The thread closes when the request closes.

type Message = { message_id: number; from_role: "family" | "donor"; full_name: string; body: string; created_at: string };

export default function Thread({ token }: { token: string }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [asked, setAsked] = useState(false);

  const load = useCallback(() => {
    get<Message[]>(`/api/track/${token}/messages`).then(setMessages).catch(() => {});
  }, [token]);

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
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" style={{ marginTop: 20 }}>
      <div className="spread" style={{ marginBottom: 8 }}>
        <b>Message the donor</b>
        <span className="small">No phone numbers. This thread closes when the donation is done.</span>
      </div>
      {messages.length === 0 && (
        <p className="small">Nothing yet. Say who you are and where to meet, for example &ldquo;I am the patient&rsquo;s brother, waiting at the blood bank counter&rdquo;.</p>
      )}
      <ul style={{ listStyle: "none", padding: 0, display: "grid", gap: 8 }}>
        {messages.map((m) => (
          <li key={m.message_id} className={m.from_role === "family" ? "notice" : "notice ok"}>
            <span className="small">{m.from_role === "family" ? "You" : m.full_name} · {new Date(m.created_at).toLocaleTimeString()}</span>
            <div>{m.body}</div>
          </li>
        ))}
      </ul>
      <div className="spread" style={{ marginTop: 10, gap: 10 }}>
        <span className="small">Prefer a phone call? Press once. Our team rings you and the donor, and joins the call.</span>
        <button className="btn ghost sm" onClick={async () => {
          setError("");
          try {
            await post(`/api/track/${token}/call-me`, {});
            setAsked(true);
          } catch (err) {
            setError((err as Error).message);
          }
        }} disabled={asked}>{asked ? "We are calling you" : "Ask us to call"}</button>
      </div>
      {!closed && (
        <div className="spread" style={{ marginTop: 8 }}>
          <span className="small">If the donor pressures you for money or behaves badly, tell us.</span>
          <select className="input" style={{ width: "auto", minWidth: 215 }} defaultValue="" onChange={async (e) => {
            if (!e.target.value) return;
            try {
              await post(`/api/track/${token}/report`, { reason: e.target.value });
              setError("");
              alert("Recorded. Two independent reports block that account.");
            } catch (err) {
              setError((err as Error).message);
            }
            e.target.value = "";
          }}>
            <option value="">Report the donor…</option>
            <option value="pressure">Asked for money</option>
            <option value="offensive">Rude or threatening</option>
            <option value="spam">Never turned up</option>
            <option value="other">Something else</option>
          </select>
        </div>
      )}

      <form onSubmit={send} className="row" style={{ gap: 8, marginTop: 10 }}>
        <input className="input" value={text} maxLength={500} placeholder="Write a short message"
               onChange={(e) => setText(e.target.value)} />
        <button className="btn" disabled={busy || !text.trim()}>Send</button>
      </form>
      {error && <p className="small" style={{ color: "var(--red)" }}>{error}</p>}
    </section>
  );
}
