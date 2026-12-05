"use client";

import { useEffect, useState } from "react";
import { get, post } from "@/lib/api";

// The two questions before a yes (phase 1, slice 3). Any bad answer changes the verdict, and the
// database refuses the accept. The answers themselves are never stored: only the verdict is.

type Question = { q_key: string; question: string };
type Verdict = { verdict: string; message: string };

export default function HealthCheck({ requestId, onReady }: { requestId: number; onReady?: () => void }) {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [yes, setYes] = useState<string[]>([]);
  const [state, setState] = useState<Verdict | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    get<Question[]>("/api/health/questions").then(setQuestions).catch(() => {});
    get<Verdict>(`/api/alerts/${requestId}/health`).then(setState).catch(() => {});
  }, [requestId]);

  async function save() {
    const res = await post<{ verdict: string }>("/api/me/health", { yes });
    setSaved(true);
    setState(await get<Verdict>(`/api/alerts/${requestId}/health`));
    setYes([]);
    onReady?.();
    return res;
  }

  const blocked = state && state.verdict !== "can_donate";

  return (
    <div className="stack" style={{ marginTop: 16 }}>
      <div className={`notice ${blocked ? "warn" : "ok"}`}>
        <b>{state ? state.message : "Checking your health status…"}</b>
        {blocked && <span className="small" style={{ display: "block" }}>The blood bank decides on the day. This is our own check so you do not travel for nothing.</span>}
      </div>
      <details>
        <summary className="small">Answer two quick questions again</summary>
        <ul className="list" style={{ marginTop: 8 }}>
          {questions.map((q) => (
            <li key={q.q_key}>
              <label className="row" style={{ gap: 8 }}>
                <input type="checkbox" checked={yes.includes(q.q_key)}
                       onChange={(e) => setYes(e.target.checked ? [...yes, q.q_key] : yes.filter((k) => k !== q.q_key))} />
                <span className="small">{q.question}</span>
              </label>
            </li>
          ))}
        </ul>
        <button className="btn sm" onClick={save} disabled={yes.length === 0 && !saved}>Save answers</button>
        {saved && <span className="small"> Saved. Your answers were used and discarded.</span>}
      </details>
    </div>
  );
}
