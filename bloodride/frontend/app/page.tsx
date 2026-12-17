"use client";

import Link from "next/link";
import { useLang } from "@/lib/i18n";

const ARROW = (
  <span className="btn-arrow" aria-hidden="true">
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  </span>
);

const DOORS = [
  {
    href: "/request",
    label: ["I need blood", "আমার রক্ত দরকার"],
    what: [
      "Upload the doctor's slip. The hospital checks shelf stock or approves live matching, then we bring a donor to the blood bank.",
      "ডাক্তারের স্লিপ আপলোড করুন। হাসপাতাল শেলফ স্টক দেখবে, অথবা সরাসরি ডোনার খোঁজার অনুমোদন দেবে, তারপর আমরা ডোনারকে ব্লাড ব্যাংকে নিয়ে আসব।",
    ],
    cta: ["Request blood", "রক্তের আবেদন"],
    variant: "dark" as const,
  },
  {
    href: "/donor",
    label: ["I give blood", "আমি রক্ত দিই"],
    what: [
      "Receive an alert only when your blood group is needed near you, past your 90-day or 120-day medical rest, and inside your limits.",
      "শুধু তখনই অ্যালার্ট পাবেন যখন আপনার গ্রুপের রক্ত কাছেই দরকার, আপনার ৯০ বা ১২০ দিনের বিশ্রাম শেষ, আর আপনার সীমার ভেতরে।",
    ],
    cta: ["Open my page", "আমার পেজ খুলুন"],
    variant: "primary" as const,
  },
  {
    href: "/staff",
    label: ["I work at a hospital", "আমি হাসপাতালে কাজ করি"],
    what: [
      "Inspect slips, issue shelf stock with 24h replacement, verify donor arrival codes, and tap one of three verdict-only outcome buttons.",
      "স্লিপ দেখুন, ২৪ ঘণ্টার রিপ্লেসমেন্টসহ শেলফ স্টক দিন, ডোনারের আগমন কোড যাচাই করুন, আর তিনটি ফলাফল বোতামের একটি চাপুন।",
    ],
    cta: ["Hospital staff sign in", "হাসপাতাল স্টাফ সাইন ইন"],
    variant: "secondary" as const,
  },
];

const STEPS = [
  {
    title: ["Upload doctor's slip", "ডাক্তারের স্লিপ আপলোড"],
    detail: [
      "A family submits a request with a photo of the doctor's slip and an optional verified circle invite code.",
      "পরিবার ডাক্তারের স্লিপের ছবি দিয়ে আবেদন করে, চাইলে যাচাই করা সার্কেলের ইনভাইট কোডও দিতে পারে।",
    ],
  },
  {
    title: ["Hospital verification", "হাসপাতালের যাচাই"],
    detail: [
      "Hospital staff check shelf stock or approve the request. No donor is alerted before human verification.",
      "হাসপাতালের স্টাফ শেলফ স্টক দেখেন বা আবেদন অনুমোদন করেন। মানুষ যাচাই করার আগে কোনো ডোনারকে অ্যালার্ট যায় না।",
    ],
  },
  {
    title: ["Matched nearby", "কাছেই মিলিয়ে দেওয়া"],
    detail: [
      "Proven circles and nearby eligible donors are alerted in widening rings, and the first to accept locks the slot.",
      "যাচাই করা সার্কেল ও কাছের উপযুক্ত ডোনারদের ধাপে ধাপে দূরে গিয়ে জানানো হয়, প্রথম যে রাজি হন তিনি জায়গাটি নিশ্চিত করেন।",
    ],
  },
  {
    title: ["Escorted round trip", "রাইডারসহ আসা-যাওয়া"],
    detail: [
      "A vetted rider escorts the donor with 4-digit geofenced codes, 20-minute rest protection, and a ride home.",
      "যাচাই করা রাইডার ৪ সংখ্যার জিওফেন্স কোড, ২০ মিনিটের বিশ্রাম সুরক্ষা আর ফেরার রাইড নিয়ে ডোনারের সঙ্গে থাকেন।",
    ],
  },
];

export default function Home() {
  const { tx } = useLang();
  return (
    <main style={{ paddingTop: 0, paddingBottom: 0 }}>
      <section className="hero">
        <div className="container">
          <h1>
            {tx("What do you ", "আপনার কী ")}<span className="red">{tx("need?", "প্রয়োজন?")}</span>
          </h1>
          <p className="lead">
            {tx(
              "We move blood donors to the hospital and back in Dhaka, so a willing donor never drops out because of traffic, fare cost, or confusion.",
              "ঢাকায় রক্তদাতাদের হাসপাতালে নিয়ে যাই, আবার বাসায় পৌঁছে দিই, যাতে যানজট, ভাড়া বা বিভ্রান্তির কারণে ইচ্ছুক কোনো ডোনার পিছিয়ে না পড়েন।",
            )}
          </p>
          <div className="hero-meta">
            <span className="pill-badge crimson">{tx("Blood is always free", "রক্ত সবসময় বিনামূল্যে")}</span>
            <span className="pill-badge emerald">{tx("Zero family phone exposure", "পরিবারের ফোন নম্বর কখনো প্রকাশ পায় না")}</span>
          </div>
        </div>
      </section>

      <section style={{ padding: "0 0 52px" }}>
        <div className="container">
          <div className="grid three">
            {DOORS.map((d) => {
              const isDark = d.variant === "dark";
              const btnClass =
                d.variant === "dark"
                  ? "btn red block"
                  : d.variant === "primary"
                    ? "btn block"
                    : "btn secondary block";
              return (
                <div
                  className={isDark ? "dark-card lift" : "card lift"}
                  key={d.href}
                  style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 18 }}
                >
                  <div>
                    <h2 style={{ fontSize: "1.25rem", margin: 0 }}>{tx(d.label[0], d.label[1])}</h2>
                    <p style={{ marginTop: 8 }}>{tx(d.what[0], d.what[1])}</p>
                  </div>
                  <Link className={btnClass} href={d.href}>
                    {tx(d.cta[0], d.cta[1])} {ARROW}
                  </Link>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section style={{ padding: "12px 0 68px" }}>
        <div className="container" style={{ borderTop: "var(--hairline)", paddingTop: 40 }}>
          <h2 style={{ fontSize: "clamp(1.35rem, 2.5vw, 1.85rem)", maxWidth: 680, marginBottom: 22 }}>
            {tx(
              "Four steps, and the donor's only job is to give blood.",
              "চারটি ধাপ, ডোনারের একমাত্র কাজ রক্ত দেওয়া।",
            )}
          </h2>
          <div className="grid two">
            {STEPS.map((step) => (
              <div key={step.title[0]} className="card">
                <h3 style={{ marginBottom: 6 }}>{tx(step.title[0], step.title[1])}</h3>
                <p className="muted" style={{ fontSize: "0.9375rem" }}>{tx(step.detail[0], step.detail[1])}</p>
              </div>
            ))}
          </div>
          <div className="spread" style={{ marginTop: 26 }}>
            <p className="small" style={{ maxWidth: 540 }}>
              {tx(
                "Blood is always free. Donors pay nothing, families pay only the fixed ride fare (or a Campus Charity Fund sponsors it), and the hospital conducts every medical test.",
                "রক্ত সবসময় বিনামূল্যে। ডোনার কোনো টাকা দেন না, পরিবার শুধু নির্দিষ্ট রাইডের ভাড়া দেয় (অথবা ক্যাম্পাস চ্যারিটি ফান্ড সেটি বহন করে), আর সব মেডিকেল পরীক্ষা হাসপাতালই করে।",
              )}
            </p>
            <div className="row">
              <Link href="/flow" className="btn ghost sm">{tx("Read 8-stage flow", "৮ ধাপের ফ্লো দেখুন")}</Link>
              <Link href="/posters" className="btn ghost sm">{tx("Hospital QR posters", "হাসপাতালের QR পোস্টার")}</Link>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
