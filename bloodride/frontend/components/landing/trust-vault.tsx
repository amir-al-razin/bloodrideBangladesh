"use client";

import { useMemo, useState } from "react";
import { useLang } from "@/lib/i18n";

type Bi = [string, string];

type HealthFlag = "fever" | "underage" | "surgery" | "clear";

const MAX_ATTEMPTS = 5;

const HEALTH_OPTIONS: { id: HealthFlag; label: Bi }[] = [
  { id: "fever", label: ["Had fever this week?", "এই সপ্তাহে জ্বর ছিল?"] },
  { id: "underage", label: ["Age under 18?", "বয়স ১৮ বছরের কম?"] },
  { id: "surgery", label: ["Previous surgery?", "আগে অপারেশন হয়েছে?"] },
  { id: "clear", label: ["All clear", "সব ঠিক আছে"] },
];

const COMPARE_ROWS: {
  topic: Bi;
  without: Bi;
  withApp: Bi;
}[] = [
  {
    topic: ["Random 2 AM calls", "রাত ২টায় অচেনা কল"],
    without: [
      "Your mobile number sits on public posts and gets called for weeks, even right after you donated.",
      "আপনার ফোন নম্বর প্রকাশ্য পোস্টে থেকে যায়, রক্ত দেওয়ার পরও সপ্তাহজুড়ে অচেনা কল আসতেই থাকে।",
    ],
    withApp: [
      "Alerts respect your 90-day or 120-day rest and quiet hours. Families never see your phone number.",
      "৯০ বা ১২০ দিনের বিশ্রাম মেনে শুধু উপযুক্ত সময়ে অ্যালার্ট আসে। পরিবার কখনো আপনার নম্বর দেখে না।",
    ],
  },
  {
    topic: ["Fake requests & brokers", "ভুয়া আবেদন ও দালাল"],
    without: [
      "Forwarded screenshots circulate with no hospital check, wasting hours for donors and trapping families.",
      "হাসপাতালের যাচাই ছাড়াই পুরোনো স্ক্রিনশট ঘোরে, ডোনারের সময় নষ্ট হয় আর পরিবার দালালের ফাঁদে পড়ে।",
    ],
    withApp: [
      "Every doctor's slip is checked for reuse and approved by a real person at the blood bank before any alert goes out.",
      "প্রতিটি ডাক্তারের স্লিপ যাচাই করে ব্লাড ব্যাংকের একজন মানুষ অনুমোদন না দেওয়া পর্যন্ত কোনো অ্যালার্ট যায় না।",
    ],
  },
  {
    topic: ["Traffic & transport fare", "যানজট ও যাতায়াতের ভাড়া"],
    without: [
      "Donors often cancel because finding a ride across Dhaka or paying both ways out of pocket is exhausting.",
      "ঢাকার যানজটে গাড়ি না পাওয়া বা নিজের পকেট থেকে আসা-যাওয়ার ভাড়া দেওয়ার কারণে অনেক ডোনার শেষ মুহূর্তে না বলেন।",
    ],
    withApp: [
      "A vetted rider picks the donor up, waits at the bank, and takes them home. Family pays the fixed fare or a charity fund helps.",
      "যাচাই করা রাইডার ডোনারকে নিয়ে যান, অপেক্ষা করেন, আর বাসায় নামিয়ে দেন। নির্দিষ্ট ভাড়া পরিবার দেয় বা চ্যারিটি ফান্ড সহায়তা করে।",
    ],
  },
  {
    topic: ["Hospital queue & repeat forms", "হাসপাতালের লাইন ও বারবার ফর্ম"],
    without: [
      "Families repeat patient details across dozens of counters while unsure if matching stock is already on the shelf.",
      "শেলফে রক্ত আছে কি না না জেনেই পরিবারকে বারবার একই তথ্য লিখতে আর ঘণ্টার পর ঘণ্টা অপেক্ষা করতে হয়।",
    ],
    withApp: [
      "Staff check shelf stock first and issue it right away when available, starting a calm 24-hour replacement search.",
      "স্টাফ আগে শেলফ স্টক দেখেন এবং থাকলে সঙ্গে সঙ্গে দিয়ে দেন, পাশাপাশি ২৪ ঘণ্টার রিপ্লেসমেন্ট খোঁজ চালু করেন।",
    ],
  },
  {
    topic: ["Health privacy", "স্বাস্থ্যের গোপনীয়তা"],
    without: [
      "Sensitive reasons get shared aloud at crowded desks or typed into chat threads anyone can screenshot.",
      "ব্যক্তিগত কারণ ভিড়ের মধ্যে জোরে বলা হয় বা চ্যাটে লেখা হয় যা যে কেউ স্ক্রিনশট নিতে পারে।",
    ],
    withApp: [
      "Only one simple verdict is stored (Can donate today, Wait until a date, or Can't donate). Never a disease name.",
      "শুধু একটি সহজ ফলাফল জমা থাকে (আজ দিতে পারবেন, নির্দিষ্ট তারিখ পর্যন্ত অপেক্ষা, বা পারবেন না)। কোনো রোগের নাম নয়।",
    ],
  },
  {
    topic: ["Rejected donor stranded", "ফিরে যাওয়া ডোনারের বিপত্তি"],
    without: [
      "If screening says 'not today', the donor is left to find their own way back across town after losing half a day.",
      "পরীক্ষায় 'আজ নয়' বললে ডোনারকে অর্ধেক দিন নষ্ট করে নিজের খরচেই একা বাসায় ফিরতে হয়।",
    ],
    withApp: [
      "Even after a 'Not today' verdict at the counter, the donor's promised ride home still runs with no penalty.",
      "কাউন্টারে 'আজ নয়' বলা হলেও ডোনারের প্রতিশ্রুত ফেরার রাইড কোনো জরিমানা ছাড়াই চালু থাকে।",
    ],
  },
];

function formatFutureDate(daysAhead: number, lang: "en" | "bn"): string {
  const d = new Date(Date.UTC(2026, 11, 24) + daysAhead * 86400000);
  if (lang === "bn") {
    const months = ["জানু", "ফেব্রু", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টে", "অক্টো", "নভে", "ডিসে"];
    return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  }
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function generatePin(current: string): string {
  let next = current;
  while (next === current) {
    next = String(Math.floor(1000 + Math.random() * 9000));
  }
  return next;
}

export function TrustVault() {
  const { tx, lang } = useLang();

  // Playground 1: 4-Digit Handshake Simulator
  const [donorPin, setDonorPin] = useState("4829");
  const [enteredPin, setEnteredPin] = useState("");
  const [attempts, setAttempts] = useState(0);
  const [pinStatus, setPinStatus] = useState<"idle" | "verified" | "wrong" | "locked">("idle");
  const [shakeKey, setShakeKey] = useState(0);

  // Playground 2: Health Privacy X-Ray Shredder
  const [selectedFlags, setSelectedFlags] = useState<HealthFlag[]>(["fever"]);
  const [shredded, setShredded] = useState(false);

  // Playground 3: Without vs With Toggle
  const [compareMode, setCompareMode] = useState<"without" | "with">("with");

  function handleDigit(d: string) {
    if (pinStatus === "locked" || pinStatus === "verified") return;
    if (enteredPin.length >= 4) return;
    setEnteredPin((prev) => prev + d);
    if (pinStatus === "wrong") setPinStatus("idle");
  }

  function handleClear() {
    if (pinStatus === "locked" || pinStatus === "verified") return;
    setEnteredPin("");
    if (pinStatus === "wrong") setPinStatus("idle");
  }

  function handleConfirm() {
    if (pinStatus === "locked" || pinStatus === "verified") return;
    if (enteredPin.length !== 4) return;
    if (enteredPin === donorPin) {
      setPinStatus("verified");
      return;
    }
    const nextAttempts = attempts + 1;
    setAttempts(nextAttempts);
    setShakeKey((k) => k + 1);
    if (nextAttempts >= MAX_ATTEMPTS) {
      setPinStatus("locked");
      setEnteredPin("");
    } else {
      setPinStatus("wrong");
      setEnteredPin("");
    }
  }

  function handleNewCode() {
    setDonorPin((prev) => generatePin(prev));
    setEnteredPin("");
    setAttempts(0);
    setPinStatus("idle");
  }

  function handleOpsUnlock() {
    setAttempts(0);
    setEnteredPin("");
    setPinStatus("idle");
  }

  function toggleFlag(flag: HealthFlag) {
    setShredded(false);
    if (flag === "clear") {
      setSelectedFlags(["clear"]);
      return;
    }
    setSelectedFlags((prev) => {
      const cleaned = prev.filter((f) => f !== "clear");
      if (cleaned.includes(flag)) {
        const next = cleaned.filter((f) => f !== flag);
        return next.length === 0 ? ["clear"] : next;
      }
      return [...cleaned, flag];
    });
  }

  const verdict = useMemo(() => {
    if (selectedFlags.includes("underage")) {
      return {
        tone: "crimson" as const,
        label: tx("Can't donate", "রক্ত দেওয়া যাবে না"),
        note: tx(
          "Only this verdict stays in the database. No age detail or note is stored beside it.",
          "ডেটাবেজে শুধু এই ফলাফলটি থাকে। বয়সের কোনো তথ্য বা বাড়তি নোট জমা থাকে না।",
        ),
      };
    }
    if (selectedFlags.includes("surgery")) {
      const dateStr = formatFutureDate(180, lang);
      return {
        tone: "ochre" as const,
        label: tx(`Wait until ${dateStr}`, `${dateStr} পর্যন্ত অপেক্ষা`),
        note: tx(
          "Only a rest date stays in the database. Never the surgery name or history.",
          "ডেটাবেজে শুধু বিশ্রামের তারিখ থাকে। অপারেশনের নাম বা ইতিহাস কখনো নয়।",
        ),
      };
    }
    if (selectedFlags.includes("fever")) {
      const dateStr = formatFutureDate(14, lang);
      return {
        tone: "ochre" as const,
        label: tx(`Wait until ${dateStr}`, `${dateStr} পর্যন্ত অপেক্ষা`),
        note: tx(
          "Only a short wait date stays in the database. Never the word fever or any symptom.",
          "ডেটাবেজে শুধু কয়েক দিনের অপেক্ষার তারিখ থাকে। জ্বর বা কোনো উপসর্গের নাম নয়।",
        ),
      };
    }
    return {
      tone: "emerald" as const,
      label: tx("Can donate today", "আজ রক্ত দিতে পারবেন"),
      note: tx(
        "The donor is unlocked for matching. Zero individual answers are kept.",
        "ডোনার রক্তদানের জন্য প্রস্তুত। কোনো ব্যক্তিগত উত্তর জমা রাখা হয় না।",
      ),
    };
  }, [selectedFlags, lang, tx]);

  return (
    <section
      id="safety"
      className="br-vault-section"
      aria-labelledby="br-vault-heading"
    >
      <style>{`
        .br-vault-section {
          padding: 72px 0;
          background: #ffffff;
        }
        .br-vault-head {
          max-width: 720px;
          margin-bottom: 36px;
        }
        .br-vault-eyebrow {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 6px 14px;
          border-radius: var(--radius-pill);
          background: var(--emerald-tint);
          color: var(--emerald);
          font-size: 0.8125rem;
          font-weight: 700;
          margin-bottom: 14px;
        }
        .br-vault-title {
          font-family: var(--font-sora), var(--font-bangla), system-ui, sans-serif;
          font-size: clamp(1.65rem, 3.2vw, 2.35rem);
          font-weight: 700;
          line-height: 1.12;
          letter-spacing: -0.025em;
          color: var(--ink);
        }
        html[lang="bn"] .br-vault-title {
          line-height: 1.32;
          letter-spacing: 0;
        }
        .br-vault-sub {
          margin-top: 12px;
          color: var(--muted);
          font-size: 1rem;
          line-height: 1.6;
          max-width: 58ch;
        }
        .br-vault-stack {
          display: flex;
          flex-direction: column;
          gap: 24px;
        }
        .br-vault-panel {
          background: var(--stone);
          border-radius: 24px;
          padding: 30px;
        }
        .br-vault-panel-head {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 16px;
          flex-wrap: wrap;
          margin-bottom: 24px;
        }
        .br-vault-step-tag {
          display: inline-flex;
          align-items: center;
          padding: 5px 12px;
          border-radius: var(--radius-pill);
          background: #ffffff;
          color: var(--ink);
          font-family: var(--font-mono), var(--font-bangla), ui-monospace, monospace;
          font-size: 0.78125rem;
          font-weight: 700;
          margin-bottom: 10px;
        }
        .br-vault-panel-title {
          font-family: var(--font-sora), var(--font-bangla), system-ui, sans-serif;
          font-size: clamp(1.25rem, 2.2vw, 1.55rem);
          font-weight: 700;
          line-height: 1.25;
          color: var(--ink);
        }
        .br-vault-panel-desc {
          margin-top: 6px;
          color: var(--muted);
          font-size: 0.9375rem;
          max-width: 56ch;
        }
        .br-vault-btn-white {
          appearance: none;
          border: 0;
          background: #ffffff;
          color: var(--ink);
          min-height: 44px;
          padding: 10px 18px;
          border-radius: var(--radius-pill);
          font-size: 0.875rem;
          font-weight: 700;
          cursor: pointer;
          transition: background-color 0.16s ease, color 0.16s ease, transform 0.16s ease;
        }
        .br-vault-btn-white:hover {
          background: var(--ink);
          color: #ffffff;
        }
        .br-vault-btn-white:focus-visible {
          outline: 2px solid var(--crimson);
          outline-offset: 2px;
        }
        .br-vault-btn-crimson {
          appearance: none;
          border: 0;
          background: var(--crimson);
          color: #ffffff;
          min-height: 46px;
          padding: 11px 22px;
          border-radius: var(--radius-pill);
          font-size: 0.9375rem;
          font-weight: 700;
          cursor: pointer;
          transition: background-color 0.16s ease, transform 0.16s ease;
        }
        .br-vault-btn-crimson:hover {
          background: var(--crimson-dark);
          transform: translateY(-1px);
        }
        .br-vault-btn-crimson:focus-visible {
          outline: 2px solid var(--ink);
          outline-offset: 2px;
        }

        /* 1. Side-by-side miniature phones */
        .br-vault-phones {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 18px;
          align-items: stretch;
        }
        .br-vault-phone {
          border-radius: 26px;
          padding: 20px 22px 24px;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          gap: 18px;
        }
        .br-vault-phone.donor {
          background: var(--ink);
          color: #ffffff;
        }
        .br-vault-phone.rider {
          background: #ffffff;
          color: var(--ink);
        }
        .br-vault-notch {
          width: 64px;
          height: 6px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.2);
          margin: 0 auto 4px;
        }
        .br-vault-phone.rider .br-vault-notch {
          background: #dfe4ee;
        }
        .br-vault-phone-label {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          font-size: 0.8125rem;
          font-weight: 700;
        }
        .br-vault-phone.donor .br-vault-phone-label {
          color: var(--dark-muted);
        }
        .br-vault-phone.rider .br-vault-phone-label {
          color: var(--muted);
        }
        .br-vault-pin-display {
          background: rgba(255, 255, 255, 0.09);
          border-radius: 18px;
          padding: 22px 16px;
          text-align: center;
        }
        .br-vault-pin-code {
          font-family: var(--font-mono), ui-monospace, monospace;
          font-size: clamp(2.1rem, 4.2vw, 2.85rem);
          font-weight: 700;
          letter-spacing: 0.22em;
          color: #ffffff;
          font-variant-numeric: tabular-nums;
          line-height: 1.1;
          padding-left: 0.22em;
        }
        .br-vault-pin-caption {
          margin-top: 10px;
          font-size: 0.84375rem;
          color: var(--dark-muted);
        }
        .br-vault-slots {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 8px;
        }
        .br-vault-slot {
          height: 52px;
          border-radius: 12px;
          background: var(--stone);
          display: grid;
          place-items: center;
          font-family: var(--font-mono), ui-monospace, monospace;
          font-size: 1.35rem;
          font-weight: 700;
          color: #98a2b3;
        }
        .br-vault-slot.active {
          background: #e6ebf2;
          box-shadow: inset 0 0 0 2px rgba(10, 13, 18, 0.22);
        }
        .br-vault-slot.filled {
          background: #e6ebf2;
          color: var(--ink);
        }
        .br-vault-slot.verified {
          background: var(--emerald-tint);
          color: var(--emerald);
        }
        .br-vault-slot.locked {
          background: var(--crimson-tint);
          color: var(--crimson);
        }
        .br-vault-shake {
          animation: brVaultShake 0.34s ease;
        }
        @keyframes brVaultShake {
          0%, 100% { transform: translateX(0); }
          20% { transform: translateX(-6px); }
          40% { transform: translateX(6px); }
          60% { transform: translateX(-4px); }
          80% { transform: translateX(4px); }
        }
        .br-vault-keypad {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 8px;
        }
        .br-vault-key {
          appearance: none;
          border: 0;
          min-height: 46px;
          border-radius: 12px;
          background: var(--stone);
          color: var(--ink);
          font-family: var(--font-mono), var(--font-bangla), ui-monospace, monospace;
          font-size: 1rem;
          font-weight: 700;
          cursor: pointer;
          transition: background-color 0.14s ease, color 0.14s ease, transform 0.12s ease;
        }
        .br-vault-key:hover:not(:disabled) {
          background: var(--ink);
          color: #ffffff;
        }
        .br-vault-key:active:not(:disabled) {
          transform: scale(0.96);
        }
        .br-vault-key:disabled {
          opacity: 0.4;
          cursor: not-allowed;
        }
        .br-vault-key.confirm {
          background: var(--ink);
          color: #ffffff;
          font-family: var(--font-dm), var(--font-bangla), system-ui, sans-serif;
          font-size: 0.875rem;
        }
        .br-vault-key.confirm:hover:not(:disabled) {
          background: var(--crimson);
        }
        .br-vault-key.clear {
          font-family: var(--font-dm), var(--font-bangla), system-ui, sans-serif;
          font-size: 0.84375rem;
          color: var(--muted);
        }
        .br-vault-seal {
          padding: 14px 16px;
          border-radius: 14px;
          font-size: 0.875rem;
          font-weight: 700;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          flex-wrap: wrap;
          animation: brVaultPop 0.28s var(--ease-out) both;
        }
        @keyframes brVaultPop {
          from { opacity: 0; transform: scale(0.96); }
          to { opacity: 1; transform: scale(1); }
        }
        .br-vault-seal.emerald {
          background: var(--emerald-tint);
          color: var(--emerald);
        }
        .br-vault-seal.crimson {
          background: var(--crimson-tint);
          color: var(--crimson);
        }
        .br-vault-seal.ochre {
          background: var(--ochre-tint);
          color: var(--ochre);
        }
        .br-vault-takeaway {
          margin-top: 18px;
          padding: 14px 18px;
          border-radius: 14px;
          background: #ffffff;
          color: var(--ink-2);
          font-size: 0.9rem;
          line-height: 1.55;
        }
        .br-vault-takeaway strong {
          color: var(--ink);
        }

        /* 2. Health Privacy Shredder */
        .br-vault-shred-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
          gap: 18px;
          align-items: stretch;
        }
        .br-vault-shred-box {
          background: #ffffff;
          border-radius: 20px;
          padding: 22px;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          gap: 18px;
        }
        .br-vault-flag-list {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }
        .br-vault-flag {
          appearance: none;
          border: 0;
          min-height: 44px;
          padding: 9px 16px;
          border-radius: var(--radius-pill);
          background: var(--stone);
          color: var(--ink);
          font-size: 0.875rem;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 0.2s ease, color 0.2s ease, opacity 0.35s ease, transform 0.35s ease;
        }
        .br-vault-flag:hover {
          background: #dfe4ee;
        }
        .br-vault-flag.is-on {
          background: var(--ink);
          color: #ffffff;
        }
        .br-vault-flag.is-shredded {
          text-decoration: line-through;
          opacity: 0.28;
          transform: scale(0.92);
        }
        .br-vault-flag:focus-visible {
          outline: 2px solid var(--crimson);
          outline-offset: 2px;
        }
        .br-vault-db-box {
          background: var(--ink);
          color: #ffffff;
          border-radius: 20px;
          padding: 24px;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          gap: 16px;
        }
        .br-vault-db-kicker {
          font-family: var(--font-mono), var(--font-bangla), ui-monospace, monospace;
          font-size: 0.78125rem;
          font-weight: 700;
          color: var(--dark-muted);
        }
        .br-vault-capsule {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 12px 18px;
          border-radius: var(--radius-pill);
          font-family: var(--font-sora), var(--font-bangla), system-ui, sans-serif;
          font-size: 1.05rem;
          font-weight: 700;
          animation: brVaultPop 0.32s var(--ease-out) both;
          align-self: flex-start;
        }
        .br-vault-capsule.emerald {
          background: rgba(16, 185, 129, 0.22);
          color: #6ee7b7;
        }
        .br-vault-capsule.ochre {
          background: rgba(245, 158, 11, 0.22);
          color: #fcd34d;
        }
        .br-vault-capsule.crimson {
          background: var(--crimson);
          color: #ffffff;
        }
        .br-vault-db-meta {
          padding-top: 14px;
          border-top: 1px solid rgba(255, 255, 255, 0.14);
          font-size: 0.84375rem;
          color: var(--dark-muted);
          display: flex;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
        }
        .br-vault-db-meta strong {
          color: #ffffff;
          font-family: var(--font-mono), var(--font-bangla), ui-monospace, monospace;
        }

        /* 3. Without vs With toggle */
        .br-vault-toggle-track {
          display: inline-flex;
          gap: 4px;
          padding: 5px;
          border-radius: var(--radius-pill);
          background: #ffffff;
          flex-wrap: wrap;
        }
        .br-vault-toggle-btn {
          appearance: none;
          border: 0;
          min-height: 42px;
          padding: 9px 18px;
          border-radius: var(--radius-pill);
          background: transparent;
          color: var(--ink-2);
          font-size: 0.875rem;
          font-weight: 700;
          cursor: pointer;
          transition: background-color 0.16s ease, color 0.16s ease;
        }
        .br-vault-toggle-btn.is-without {
          background: var(--crimson-tint);
          color: var(--crimson);
        }
        .br-vault-toggle-btn.is-with {
          background: var(--ink);
          color: #ffffff;
        }
        .br-vault-compare-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 14px;
          animation: brVaultPop 0.28s var(--ease-out) both;
        }
        .br-vault-compare-card {
          border-radius: 18px;
          padding: 20px;
          background: #ffffff;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .br-vault-compare-card.is-with {
          background: #ffffff;
        }
        .br-vault-compare-card.is-without {
          background: #fff5f6;
        }
        .br-vault-compare-topic {
          font-family: var(--font-sora), var(--font-bangla), system-ui, sans-serif;
          font-size: 0.98rem;
          font-weight: 700;
          color: var(--ink);
        }
        .br-vault-compare-body {
          font-size: 0.875rem;
          line-height: 1.56;
          color: var(--muted);
        }
        .br-vault-compare-card.is-without .br-vault-compare-body {
          color: #6b2b39;
        }
        .br-vault-compare-badge {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-size: 0.78125rem;
          font-weight: 700;
          padding: 4px 10px;
          border-radius: var(--radius-pill);
          align-self: flex-start;
        }
        .br-vault-compare-badge.bad {
          background: var(--crimson-tint);
          color: var(--crimson);
        }
        .br-vault-compare-badge.good {
          background: var(--emerald-tint);
          color: var(--emerald);
        }

        @media (max-width: 900px) {
          .br-vault-compare-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .br-vault-shred-grid {
            grid-template-columns: 1fr;
          }
        }
        @media (max-width: 680px) {
          .br-vault-section {
            padding: 52px 0;
          }
          .br-vault-panel {
            padding: 20px;
          }
          .br-vault-phones {
            grid-template-columns: 1fr;
          }
          .br-vault-compare-grid {
            grid-template-columns: 1fr;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .br-vault-shake,
          .br-vault-seal,
          .br-vault-capsule,
          .br-vault-compare-grid {
            animation: none;
          }
          .br-vault-flag {
            transition: none;
          }
        }
      `}</style>

      <div className="container">
        <div className="br-vault-head">
          <span className="br-vault-eyebrow">
            {tx("Hands-on safety playground", "নিজে চালিয়ে দেখার নিরাপত্তা ল্যাব")}
          </span>
          <h2 id="br-vault-heading" className="br-vault-title">
            {tx(
              "Don't take our word for it. Try the safety locks yourself.",
              "শুধু আমাদের কথায় বিশ্বাস করবেন না। নিরাপত্তার তালাগুলো নিজেই চালিয়ে দেখুন।",
            )}
          </h2>
          <p className="br-vault-sub">
            {tx(
              "Every rule below is enforced right inside our database. Click around and try to break them.",
              "নিচের প্রতিটি নিয়ম সরাসরি আমাদের ডেটাবেজেই বাঁধা। ক্লিক করে নিজেই যাচাই করে দেখুন।",
            )}
          </p>
        </div>

        <div className="br-vault-stack">
          {/* 1. Interactive 4-Digit Handshake Simulator */}
          <div className="br-vault-panel">
            <div className="br-vault-panel-head">
              <div>
                <span className="br-vault-step-tag">{tx("Pickup handshake", "পিকআপ যাচাই কোড")}</span>
                <h3 className="br-vault-panel-title">
                  {tx("Try the 4-digit pickup lock", "৪ সংখ্যার পিকআপ তালা চালিয়ে দেখুন")}
                </h3>
                <p className="br-vault-panel-desc">
                  {tx(
                    "Type the right code from the donor's phone to start the ride, or enter wrong codes 5 times to trigger the automatic lockout.",
                    "রাইড শুরু করতে ডোনারের ফোনের সঠিক কোডটি দিন, অথবা ৫ বার ভুল কোড দিয়ে স্বয়ংক্রিয় লকআউট দেখে নিন।",
                  )}
                </p>
              </div>
              <button type="button" className="br-vault-btn-white" onClick={handleNewCode}>
                {tx("New random code", "নতুন কোড নিন")}
              </button>
            </div>

            <div className="br-vault-phones">
              {/* Donor mini-phone */}
              <div className="br-vault-phone donor">
                <div>
                  <div className="br-vault-notch" aria-hidden="true" />
                  <div className="br-vault-phone-label" style={{ marginTop: 10 }}>
                    <span>{tx("Donor's phone", "ডোনারের ফোন")}</span>
                    <span className="mono">{tx("PRIVATE", "গোপন")}</span>
                  </div>
                </div>
                <div className="br-vault-pin-display">
                  <div className="br-vault-pin-code" aria-label={tx(`Pickup code ${donorPin}`, `পিকআপ কোড ${donorPin}`)}>
                    {donorPin}
                  </div>
                  <p className="br-vault-pin-caption">
                    {tx(
                      "Say this code aloud only when the rider is standing in front of you.",
                      "রাইডার ঠিক আপনার সামনে দাঁড়ালেই শুধু এই কোডটি মুখে বলুন।",
                    )}
                  </p>
                </div>
                <div style={{ fontSize: "0.8125rem", color: "var(--dark-muted)", textAlign: "center" }}>
                  {tx("Never shown inside the rider's app", "রাইডারের অ্যাপে এই কোড কখনো দেখায় না")}
                </div>
              </div>

              {/* Rider mini-phone */}
              <div className="br-vault-phone rider">
                <div>
                  <div className="br-vault-notch" aria-hidden="true" />
                  <div className="br-vault-phone-label" style={{ marginTop: 10 }}>
                    <span>{tx("Rider's phone", "রাইডারের ফোন")}</span>
                    <span className="mono">
                      {attempts} / {MAX_ATTEMPTS} {tx("tries", "চেষ্টা")}
                    </span>
                  </div>
                </div>

                <div
                  key={shakeKey}
                  className={`br-vault-slots${pinStatus === "wrong" ? " br-vault-shake" : ""}`}
                  aria-label={tx("Entered code digits", "দেওয়া কোডের সংখ্যা")}
                >
                  {[0, 1, 2, 3].map((i) => {
                    const ch = enteredPin[i] ?? "";
                    const isActive = pinStatus === "idle" && !ch && i === enteredPin.length;
                    const cls = [
                      "br-vault-slot",
                      ch ? "filled" : "",
                      isActive ? "active" : "",
                      pinStatus === "verified" ? "verified" : "",
                      pinStatus === "locked" ? "locked" : "",
                    ]
                      .filter(Boolean)
                      .join(" ");
                    return (
                      <div key={i} className={cls}>
                        {pinStatus === "verified" ? donorPin[i] : ch || (
                          <span aria-hidden="true" style={{ width: 10, height: 2, borderRadius: 2, background: "#98a2b3", display: "block" }} />
                        )}
                      </div>
                    );
                  })}
                </div>

                {pinStatus === "verified" && (
                  <div className="br-vault-seal emerald" role="status">
                    <span>{tx("Pickup verified · Ride active · Leg 1 secured", "পিকআপ নিশ্চিত · রাইড চালু · ১ম ধাপ সুরক্ষিত")}</span>
                    <button type="button" className="br-vault-btn-white" onClick={handleNewCode}>
                      {tx("Try again", "আবার দেখুন")}
                    </button>
                  </div>
                )}

                {pinStatus === "wrong" && (
                  <div className="br-vault-seal ochre" role="status">
                    <span>
                      {tx(
                        `Wrong code. ${MAX_ATTEMPTS - attempts} tries left before lockout.`,
                        `কোডটি ভুল। লক হওয়ার আগে আর ${MAX_ATTEMPTS - attempts} বার চেষ্টা করা যাবে।`,
                      )}
                    </span>
                  </div>
                )}

                {pinStatus === "locked" && (
                  <div className="br-vault-seal crimson" role="alert">
                    <span>
                      {tx(
                        "Locked after 5 tries · Only BloodRide Ops can unlock",
                        "৫ বার ভুলের পর লক · শুধু BloodRide অপস খুলতে পারে",
                      )}
                    </span>
                    <button type="button" className="br-vault-btn-white" onClick={handleOpsUnlock}>
                      {tx("Simulate Ops Unlock", "অপস আনলক দেখুন")}
                    </button>
                  </div>
                )}

                <div className="br-vault-keypad">
                  {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                    <button
                      key={d}
                      type="button"
                      className="br-vault-key"
                      disabled={pinStatus === "locked" || pinStatus === "verified"}
                      onClick={() => handleDigit(d)}
                    >
                      {d}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="br-vault-key clear"
                    disabled={pinStatus === "locked" || pinStatus === "verified"}
                    onClick={handleClear}
                  >
                    {tx("Clear", "মুছুন")}
                  </button>
                  <button
                    type="button"
                    className="br-vault-key"
                    disabled={pinStatus === "locked" || pinStatus === "verified"}
                    onClick={() => handleDigit("0")}
                  >
                    0
                  </button>
                  <button
                    type="button"
                    className="br-vault-key confirm"
                    disabled={pinStatus === "locked" || pinStatus === "verified" || enteredPin.length !== 4}
                    onClick={handleConfirm}
                  >
                    {tx("Confirm", "নিশ্চিত")}
                  </button>
                </div>
              </div>
            </div>

            <p className="br-vault-takeaway">
              <strong>{tx("Why this matters:", "এটি কেন জরুরি:")}</strong>{" "}
              {tx(
                "A rider can never fake a pickup with a screenshot. They only learn the code by standing in front of you.",
                "কোনো রাইডার স্ক্রিনশট দিয়ে ভুয়া পিকআপ দেখাতে পারবেন না। আপনার সামনে না দাঁড়ালে কোড জানার কোনো উপায় নেই।",
              )}
            </p>
          </div>

          {/* 2. Health Privacy "X-Ray" Shredder */}
          <div className="br-vault-panel">
            <div className="br-vault-panel-head">
              <div>
                <span className="br-vault-step-tag">{tx("Health privacy", "স্বাস্থ্যের গোপনীয়তা")}</span>
                <h3 className="br-vault-panel-title">
                  {tx("See what we throw away before saving", "জমা রাখার আগে আমরা কী মুছে ফেলি দেখুন")}
                </h3>
                <p className="br-vault-panel-desc">
                  {tx(
                    "Pick any sample answers below and press Save like BloodRide does. Individual answers vanish immediately.",
                    "নিচের যেকোনো নমুনা উত্তর বেছে 'BloodRide-এর মতো জমা করুন' চাপুন। ব্যক্তিগত উত্তরগুলো সঙ্গে সঙ্গে হারিয়ে যাবে।",
                  )}
                </p>
              </div>
            </div>

            <div className="br-vault-shred-grid">
              <div className="br-vault-shred-box">
                <div>
                  <div style={{ fontSize: "0.84375rem", fontWeight: 700, color: "var(--muted)", marginBottom: 12 }}>
                    {tx("Sample health answers (stays only on your phone)", "নমুনা উত্তর (শুধু আপনার ফোনেই থাকে)")}
                  </div>
                  <div className="br-vault-flag-list">
                    {HEALTH_OPTIONS.map((opt) => {
                      const isOn = selectedFlags.includes(opt.id);
                      const cls = [
                        "br-vault-flag",
                        isOn ? "is-on" : "",
                        shredded && isOn ? "is-shredded" : "",
                      ]
                        .filter(Boolean)
                        .join(" ");
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          className={cls}
                          aria-pressed={isOn}
                          onClick={() => toggleFlag(opt.id)}
                        >
                          {tx(opt.label[0], opt.label[1])}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                  <button
                    type="button"
                    className="br-vault-btn-crimson"
                    onClick={() => setShredded(true)}
                  >
                    {tx("Save like BloodRide does", "BloodRide-এর মতো জমা করুন")}
                  </button>
                  {shredded && (
                    <button
                      type="button"
                      className="br-vault-btn-white"
                      style={{ background: "var(--stone)" }}
                      onClick={() => setShredded(false)}
                    >
                      {tx("Try another answer", "অন্য উত্তর দেখুন")}
                    </button>
                  )}
                </div>
              </div>

              <div className="br-vault-db-box">
                <div className="br-vault-db-kicker">
                  {shredded
                    ? tx("Saved inside our database", "আমাদের ডেটাবেজে যা জমা রইল")
                    : tx("Preview · Click Save to shred answers", "দেখুন · উত্তর মুছতে জমা করুন চাপুন")}
                </div>

                {shredded ? (
                  <div className={`br-vault-capsule ${verdict.tone}`} role="status">
                    {verdict.label}
                  </div>
                ) : (
                  <div style={{ fontSize: "0.95rem", color: "var(--dark-muted)", lineHeight: 1.55 }}>
                    {tx(
                      "Watch the exact symptoms cross out and disappear, leaving only one simple verdict capsule.",
                      "দেখুন কীভাবে নির্দিষ্ট উপসর্গগুলো কেটে গিয়ে মুছে যায়, আর শুধু একটি সহজ ফলাফল বাকি থাকে।",
                    )}
                  </div>
                )}

                {shredded && (
                  <p style={{ fontSize: "0.875rem", color: "var(--dark-muted)", lineHeight: 1.55 }}>
                    {verdict.note}
                  </p>
                )}

                <div className="br-vault-db-meta">
                  <span>{tx("Disease name stored", "রোগের নাম সংরক্ষিত")}</span>
                  <strong>{tx("None (0 fields)", "নেই (০টি তথ্য)")}</strong>
                </div>
              </div>
            </div>

            <p className="br-vault-takeaway">
              <strong>{tx("Our privacy promise:", "আমাদের গোপনীয়তার প্রতিশ্রুতি:")}</strong>{" "}
              {tx(
                "Even if someone stole our entire database, they could never read what illness anyone had.",
                "কেউ যদি আমাদের পুরো ডেটাবেজ চুরিও করে নেয়, কার কী অসুখ ছিল তা কখনোই পড়তে পারবে না।",
              )}
            </p>
          </div>

          {/* 3. Interactive Without vs With BloodRide Comparison */}
          <div className="br-vault-panel">
            <div className="br-vault-panel-head">
              <div>
                <span className="br-vault-step-tag">{tx("Dhaka reality check", "ঢাকার বাস্তব চিত্র")}</span>
                <h3 className="br-vault-panel-title">
                  {tx("Without vs. With BloodRide BD", "BloodRide ছাড়া বনাম BloodRide সহ")}
                </h3>
                <p className="br-vault-panel-desc">
                  {tx(
                    "Compare what families and donors face today with how BloodRide changes each moment.",
                    "আজকে পরিবার ও ডোনাররা যে ভোগান্তিতে পড়েন, তার সঙ্গে BloodRide-এর সমাধান মিলিয়ে দেখুন।",
                  )}
                </p>
              </div>
              <div className="br-vault-toggle-track" role="tablist" aria-label={tx("Compare mode", "তুলনা বেছে নিন")}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={compareMode === "without"}
                  className={`br-vault-toggle-btn${compareMode === "without" ? " is-without" : ""}`}
                  onClick={() => setCompareMode("without")}
                >
                  {tx("Today (Facebook groups)", "আজকে (ফেসবুক গ্রুপ)")}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={compareMode === "with"}
                  className={`br-vault-toggle-btn${compareMode === "with" ? " is-with" : ""}`}
                  onClick={() => setCompareMode("with")}
                >
                  {tx("With BloodRide BD", "BloodRide BD সহ")}
                </button>
              </div>
            </div>

            <div key={compareMode} className="br-vault-compare-grid">
              {COMPARE_ROWS.map((row) => (
                <article
                  key={row.topic[0]}
                  className={`br-vault-compare-card ${compareMode === "with" ? "is-with" : "is-without"}`}
                >
                  <span className={`br-vault-compare-badge ${compareMode === "with" ? "good" : "bad"}`}>
                    {compareMode === "with"
                      ? tx("Protected", "সুরক্ষিত")
                      : tx("Pain point", "ভোগান্তি")}
                  </span>
                  <h4 className="br-vault-compare-topic">{tx(row.topic[0], row.topic[1])}</h4>
                  <p className="br-vault-compare-body">
                    {compareMode === "with"
                      ? tx(row.withApp[0], row.withApp[1])
                      : tx(row.without[0], row.without[1])}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default TrustVault;
