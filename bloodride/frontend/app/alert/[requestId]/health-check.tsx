"use client";

import { useEffect, useState } from "react";
import { get, post } from "@/lib/api";
import { errorText, healthQuestion, useLang } from "@/lib/i18n";

// Verdict-only health status check before accepting. Individual answers are discarded after evaluation.
type Question = { q_key: string; question: string };
type Verdict = { verdict: string; message: string; wait_until?: string | null };

const VERDICT_LABEL: Record<string, [string, string]> = {
  can_donate: ["Ready to donate", "রক্ত দিতে প্রস্তুত"],
  wait: ["Temporary rest", "সাময়িক বিশ্রাম"],
  cannot: ["Doctor review needed", "ডাক্তারের পরামর্শ দরকার"],
  unasked: ["Not answered yet", "এখনো উত্তর দেননি"],
};

// The API answers the verdict in English because the same words are used by the SMS and the ops
// console. The donor reads it in whichever language they chose, so the sentence is spoken here.
const VERDICT_SAY: Record<string, [string, string]> = {
  can_donate: ["You can donate today", "আপনি আজ রক্ত দিতে পারবেন"],
  wait: ["You can donate from", "এই তারিখ থেকে রক্ত দিতে পারবেন"],
  cannot: ["Please talk to the blood bank doctor about donating", "রক্তদান নিয়ে ব্লাড ব্যাংকের ডাক্তারের সঙ্গে কথা বলুন"],
  unasked: ["Please answer the health questions first", "আগে স্বাস্থ্য সংক্রান্ত প্রশ্নের উত্তর দিন"],
};

export default function HealthCheck({ requestId, onReady }: { requestId: number; onReady?: () => void }) {
  const { lang, tx } = useLang();
  const [questions, setQuestions] = useState<Question[]>([]);
  const [yes, setYes] = useState<string[]>([]);
  const [state, setState] = useState<Verdict | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    get<Question[]>("/api/health/questions").then(setQuestions).catch(() => {});
    get<Verdict>(`/api/alerts/${requestId}/health`).then(setState).catch(() => {});
  }, [requestId]);

  async function save() {
    setError("");
    try {
      await post("/api/me/health", { yes });
      setSaved(true);
      setState(await get<Verdict>(`/api/alerts/${requestId}/health`));
      setYes([]);
      onReady?.();
    } catch (e) {
      setError(errorText(e, lang));
    }
  }

  // Nothing ticked is a real answer ("none of these is true"), so a donor who was never asked must
  // be able to save it. Otherwise a healthy first-timer has no way past the health gate.
  const unasked = state?.verdict === "unasked";

  const blocked = state ? state.verdict !== "can_donate" : false;

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="spread">
        <span className={`pill-badge ${blocked ? "ochre" : "emerald"}`}>
          {state
            ? (VERDICT_LABEL[state.verdict] ? tx(VERDICT_LABEL[state.verdict][0], VERDICT_LABEL[state.verdict][1]) : state.verdict)
            : tx("Checking", "যাচাই হচ্ছে")}
        </span>
        <span className="small">
          {state
            ? lang === "bn"
              ? `${VERDICT_SAY[state.verdict]?.[1] ?? state.message}${state.wait_until ? ` ${state.wait_until}` : ""}`
              : state.message
            : tx("Checking your health status...", "আপনার স্বাস্থ্যের অবস্থা যাচাই হচ্ছে...")}
        </span>
      </div>
      {blocked && (
        <p className="small">
          {tx(
            "The blood bank doctor decides on the day. This check only helps you avoid an unnecessary trip.",
            "চূড়ান্ত সিদ্ধান্ত ওই দিনই ব্লাড ব্যাংকের ডাক্তার নেবেন। এই যাচাই শুধু অপ্রয়োজনীয় যাতায়াত এড়াতে সাহায্য করে।",
          )}
        </p>
      )}

      <details open={unasked || undefined}>
        <summary className="small" style={{ cursor: "pointer", fontWeight: 700, minHeight: 44, display: "flex", alignItems: "center" }}>
          {unasked
            ? tx("Tick anything that is true today, then save", "আজ যেগুলো সত্য সেগুলোতে টিক দিয়ে সংরক্ষণ করুন")
            : tx("Update your health readiness check", "স্বাস্থ্য প্রস্তুতির যাচাই আপডেট করুন")}
        </summary>
        <ul className="divider-list">
          {questions.map((q) => (
            <li key={q.q_key}>
              <label className="check">
                <input
                  type="checkbox"
                  checked={yes.includes(q.q_key)}
                  onChange={(e) => setYes(e.target.checked ? [...yes, q.q_key] : yes.filter((k) => k !== q.q_key))}
                />
                <span className="small">{healthQuestion(q.q_key, q.question, lang)}</span>
              </label>
            </li>
          ))}
        </ul>
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn sm" type="button" onClick={save} disabled={yes.length === 0 && !saved && !unasked}>
            {unasked && yes.length === 0 ? tx("None of these - save", "কোনোটিই নয় - সংরক্ষণ") : tx("Save answers", "উত্তর সংরক্ষণ")}
          </button>
          {saved && (
            <span className="small">{tx("Saved. Your answers were used once and discarded.", "সংরক্ষিত। উত্তর একবার ব্যবহারের পর মুছে ফেলা হয়েছে।")}</span>
          )}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </details>
    </div>
  );
}
