"use client";

import Link from "next/link";
import { useLang } from "@/lib/i18n";

export function ClosingCta() {
  const { tx } = useLang();

  return (
    <section className="br-close-section" aria-labelledby="br-close-heading">
      <style>{`
        .br-close-section {
          padding: 40px 0 88px;
          background: #ffffff;
        }
        .br-close-card {
          background: var(--ink);
          color: #ffffff;
          border-radius: 28px;
          padding: 52px 44px;
          display: flex;
          flex-direction: column;
          gap: 32px;
        }
        .br-close-top {
          display: flex;
          flex-direction: column;
          gap: 16px;
          max-width: 680px;
        }
        .br-close-pill {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 6px 14px;
          border-radius: var(--radius-pill);
          background: rgba(255, 255, 255, 0.12);
          color: #ffffff;
          font-size: 0.8125rem;
          font-weight: 700;
          align-self: flex-start;
        }
        .br-close-title {
          font-family: var(--font-sora), var(--font-bangla), system-ui, sans-serif;
          font-size: clamp(1.75rem, 3.6vw, 2.65rem);
          font-weight: 700;
          line-height: 1.1;
          letter-spacing: -0.025em;
          color: #ffffff;
        }
        html[lang="bn"] .br-close-title {
          line-height: 1.32;
          letter-spacing: 0;
        }
        .br-close-sub {
          font-size: 1.02rem;
          line-height: 1.6;
          color: var(--dark-muted);
          max-width: 56ch;
        }
        .br-close-actions {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 12px;
        }
        .br-close-btn-crimson {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          min-height: 50px;
          padding: 13px 28px;
          border-radius: var(--radius-pill);
          background: var(--crimson);
          color: #ffffff;
          font-size: 0.96875rem;
          font-weight: 700;
          text-decoration: none;
          transition: background-color 0.16s ease, transform 0.18s var(--ease-out);
        }
        .br-close-btn-crimson:hover {
          background: var(--crimson-dark);
          transform: translateY(-1.5px);
        }
        .br-close-btn-white {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          min-height: 50px;
          padding: 13px 28px;
          border-radius: var(--radius-pill);
          background: #ffffff;
          color: var(--ink);
          font-size: 0.96875rem;
          font-weight: 700;
          text-decoration: none;
          transition: background-color 0.16s ease, color 0.16s ease, transform 0.18s var(--ease-out);
        }
        .br-close-btn-white:hover {
          background: #e6ebf2;
          transform: translateY(-1.5px);
        }
        .br-close-btn-dark {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-height: 44px;
          padding: 10px 18px;
          border-radius: var(--radius-pill);
          background: rgba(255, 255, 255, 0.12);
          color: #ffffff;
          font-size: 0.875rem;
          font-weight: 600;
          text-decoration: none;
          transition: background-color 0.16s ease, color 0.16s ease;
        }
        .br-close-btn-dark:hover {
          background: #ffffff;
          color: var(--ink);
        }
        .br-close-btn-crimson:focus-visible,
        .br-close-btn-white:focus-visible,
        .br-close-btn-dark:focus-visible {
          outline: 2px solid #ffffff;
          outline-offset: 3px;
        }
        .br-close-meta {
          padding-top: 24px;
          border-top: 1px solid rgba(255, 255, 255, 0.14);
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 14px;
          font-size: 0.875rem;
          color: var(--dark-muted);
        }
        .br-close-promise {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          color: #ffffff;
          font-weight: 700;
        }
        .br-close-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: var(--crimson);
          flex: none;
        }
        @media (max-width: 640px) {
          .br-close-section {
            padding: 24px 0 64px;
          }
          .br-close-card {
            padding: 32px 22px;
            border-radius: 22px;
          }
          .br-close-btn-crimson,
          .br-close-btn-white {
            width: 100%;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .br-close-btn-crimson:hover,
          .br-close-btn-white:hover {
            transform: none;
          }
        }
      `}</style>

      <div className="container">
        <div className="br-close-card">
          <div className="br-close-top">
            <span className="br-close-pill">
              <span className="br-close-dot" aria-hidden="true" />
              {tx("Dhaka blood transport · Always free", "ঢাকায় রক্তদাতা যাতায়াত · সবসময় বিনামূল্যে")}
            </span>
            <h2 id="br-close-heading" className="br-close-title">
              {tx(
                "Ready to try the entire flow yourself?",
                "পুরো প্রক্রিয়াটি নিজেই ব্যবহার করে দেখতে প্রস্তুত?",
              )}
            </h2>
            <p className="br-close-sub">
              {tx(
                "Send a real request without signing up, register as a donor with your rest rules protected, or explore how the hospital desk and safety locks work together.",
                "কোনো অ্যাকাউন্ট ছাড়াই আবেদন পাঠান, বিশ্রামের সুরক্ষাসহ ডোনার হিসেবে যুক্ত হন, অথবা হাসপাতাল ডেস্ক ও নিরাপত্তার নিয়মগুলো ঘুরে দেখুন।",
              )}
            </p>
          </div>

          <div className="br-close-actions">
            <Link href="/request" className="br-close-btn-crimson">
              {tx("Request blood", "রক্তের আবেদন")}
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12h14" />
                <path d="m13 6 6 6-6 6" />
              </svg>
            </Link>
            <Link href="/donor" className="br-close-btn-white">
              {tx("Become a donor", "রক্তদাতা হোন")}
            </Link>
            <Link href="/staff" className="br-close-btn-dark">
              {tx("Hospital staff", "হাসপাতাল স্টাফ")}
            </Link>
            <Link href="/flow" className="br-close-btn-dark">
              {tx("System diagram", "সিস্টেম ডায়াগ্রাম")}
            </Link>
            <Link href="/faq" className="br-close-btn-dark">
              {tx("FAQ", "প্রশ্নোত্তর")}
            </Link>
          </div>

          <div className="br-close-meta">
            <span>
              {tx(
                "Web works on any phone right now. Android Donor and Rider apps are built from the same API.",
                "যেকোনো ফোনের ব্রাউজারে এখনই চালু আছে। অ্যান্ড্রয়েড ডোনার ও রাইডার অ্যাপ একই API দিয়ে তৈরি।",
              )}
            </span>
            <span className="br-close-promise">
              <span className="br-close-dot" aria-hidden="true" />
              {tx("Zero pressure promise: Blood is always free.", "আমাদের প্রতিশ্রুতি: রক্ত সবসময় বিনামূল্যে।")}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

export default ClosingCta;
