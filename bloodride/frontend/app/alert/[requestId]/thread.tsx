"use client";

import { useCallback, useEffect, useState } from "react";
import { get, post } from "@/lib/api";

// The masked thread, donor side. No number, ever. Closes with the request.

type Message = { message_id: number; from_role: "family" | "donor"; full_name: string; body: string; created_at: string };

export default function Thread({ requestId, closed = false }: { requestId: number; closed?: boolean }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    get<Message[]>(`/api/alerts/${requestId}/messages`).then(setMessages).catch(() => {});
  }, [requestId]);
  useEffect(() => {
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [load]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setError("");
    try {
      await post(`/api/alerts/${requestId}/messages`, { body: text });
      setText("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <section className="card stack" style={{ marginTop: 20 }}>
      <div className="spread">
        <b>Messages with the family</b>
        <span className="small">No phone numbers. Closes when the donation is done.</span>
      </div>
      {messages.length === 0 && <p className="small">Nothing yet. You can tell them you are on your way.</p>}
      <ul style={{ listStyle: "none", padding: 0, display: "grid", gap: 8 }}>
        {messages.map((m) => (
          <li key={m.message_id} className={m.from_role === "donor" ? "notice ok" : "notice"}>
            <span className="small">{m.from_role === "donor" ? "You" : "The family"} · {new Date(m.created_at).toLocaleTimeString()}</span>
            <div>{m.body}</div>
          </li>
        ))}
      </ul>
      {closed ? (
        <p className="small">This thread is closed now the donation is done.</p>
      ) : (
        <form onSubmit={send} className="row" style={{ gap: 8 }}>
          <input className="input" value={text} maxLength={500} placeholder="On my way, five minutes"
                 onChange={(e) => setText(e.target.value)} />
          <button className="btn" disabled={!text.trim()}>Send</button>
        </form>
      )}
      {error && <p className="small error">{error}</p>}
    </section>
  );
}
