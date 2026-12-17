"use client";

import { useEffect, useState } from "react";
import { get, post } from "@/lib/api";
import { healthQuestion, useLang } from "@/lib/i18n";
import type { Profile } from "./types";

export default function HealthGate({ p, onNote }: { p: Profile; onNote: (s: string) => void }) {
  const { lang, tx } = useLang();
  const [questions, setQuestions] = useState<{ q_key: string; question: string }[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    get<{ q_key: string; question: string }[]>("/api/health/questions").then(setQuestions).catch(() => {});
  }, []);

  const verdictTone =
    p.health_verdict === "can_donate" ? "emerald" : p.health_verdict === "wait" ? "ochre" : p.health_verdict === "cannot" ? "crimson" : "";
  const verdictLabel =
    p.health_verdict === "can_donate"
      ? tx("Can donate", "রক্ত দিতে পারবেন")
      : p.health_verdict === "wait"
        ? tx("Temporary rest", "সাময়িক বিশ্রাম")
        : p.health_verdict === "cannot"
          ? tx("Doctor review", "ডাক্তারের পরামর্শ")
          : tx("Not answered", "উত্তর দেওয়া হয়নি");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await post("/api/me/health", { yes: answers });
      setAnswers([]);
      onNote(tx("Thank you. Your readiness verdict is updated.", "ধন্যবাদ। আপনার প্রস্তুতির ফলাফল আপডেট হয়েছে।"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack" aria-labelledby="donor-health">
      <div className="spread">
        <h2 id="donor-health">{tx("Health readiness", "স্বাস্থ্য প্রস্তুতি")}</h2>
        <span className={`pill-badge ${verdictTone}`}>{verdictLabel}</span>
      </div>
      <p className="small">
        {p.health_verdict === "can_donate"
          ? tx("You can donate today.", "আপনি আজ রক্ত দিতে পারবেন।")
          : p.health_verdict === "wait"
          ? tx(
              `Temporary rest: you can donate from ${p.can_donate_from ?? p.next_eligible_date ?? "soon"}.`,
              `সাময়িক বিশ্রাম: ${p.can_donate_from ?? p.next_eligible_date ?? "শিগগির"} থেকে রক্ত দিতে পারবেন।`,
            )
          : p.health_verdict === "cannot"
          ? tx("Please talk to the blood bank doctor before donating.", "রক্ত দেওয়ার আগে ব্লাড ব্যাংকের ডাক্তারের সঙ্গে কথা বলুন।")
          : tx("Please answer the health questions.", "স্বাস্থ্য সংক্রান্ত প্রশ্নগুলোর উত্তর দিন।")}
      </p>
      <p className="small">
        {tx(
          "Tick anything that is true today. Your individual answers are never stored: only the readiness verdict above is kept.",
          "আজ যেগুলো সত্য সেগুলোতে টিক দিন। আপনার আলাদা উত্তর কখনো সংরক্ষণ করা হয় না: শুধু উপরের ফলাফলটিই রাখা হয়।",
        )}
      </p>
      <form className="stack" onSubmit={submit}>
        <ul className="divider-list">
          {questions.map((q) => (
            <li key={q.q_key}>
              <label className="check">
                <input
                  type="checkbox"
                  checked={answers.includes(q.q_key)}
                  onChange={(e) => setAnswers(e.target.checked ? [...answers, q.q_key] : answers.filter((k) => k !== q.q_key))}
                />
                {/* The screening questions arrive from the database in English; a donor answering
                    an HIV and hepatitis questionnaire must read it in the language they chose. */}
                <span className="small">{healthQuestion(q.q_key, q.question, lang)}</span>
              </label>
            </li>
          ))}
        </ul>
        <div className="row">
          <button className="btn" type="submit" disabled={busy}>
            {busy ? tx("Saving...", "সংরক্ষণ হচ্ছে...") : tx("Save my answers", "উত্তর সংরক্ষণ করুন")}
          </button>
          <span className="small">{tx("Used once, then discarded.", "একবার ব্যবহারের পর মুছে যাবে।")}</span>
        </div>
      </form>
    </section>
  );
}
