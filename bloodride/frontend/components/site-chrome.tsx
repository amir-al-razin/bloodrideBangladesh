"use client";

import Link from "next/link";
import { useLang } from "@/lib/i18n";

// The one bilingual switch. English is the default paint, so every documented marker on the
// page stays English until a person asks for Bangla, in one tap, from any screen.
function LangToggle() {
  const { lang, toggleLang } = useLang();
  return (
    <button
      type="button"
      className="lang-pill"
      data-testid="lang-toggle"
      aria-label="Switch language"
      aria-pressed={lang === "bn"}
      onClick={toggleLang}
    >
      <span lang={lang === "en" ? "bn" : "en"}>{lang === "en" ? "বাংলা" : "EN"}</span>
    </button>
  );
}

export function SiteHeader() {
  const { tx } = useLang();
  return (
    <header className="header">
      <div className="container">
        <Link href="/" className="logo">
          <span className="logo-mark" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2.5C12 2.5 5.5 10 5.5 14.8a6.5 6.5 0 0 0 13 0C18.5 10 12 2.5 12 2.5z" />
            </svg>
          </span>
          <span>BloodRide BD</span>
        </Link>
        <nav className="nav" aria-label={tx("Primary navigation", "প্রধান নেভিগেশন")}>
          <Link href="/flow" className="nav-pill hide-sm">{tx("System flow", "সিস্টেম ফ্লো")}</Link>
          <Link href="/faq" className="nav-pill hide-sm">{tx("FAQ", "সচরাচর প্রশ্ন")}</Link>
          <Link href="/request" className="nav-pill hide-sm">{tx("Request blood", "রক্তের আবেদন")}</Link>
          <Link href="/staff" className="nav-pill hide-sm">{tx("Hospital staff", "হাসপাতাল স্টাফ")}</Link>
          <Link href="/donor" className="btn sm">{tx("I am a donor", "আমি রক্তদাতা")}</Link>
          <LangToggle />
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  const { tx } = useLang();
  return (
    <footer className="footer">
      <div className="container">
        <span>{tx("BloodRide BD - Dhaka - Blood is always free", "BloodRide BD - ঢাকা - রক্ত সবসময় বিনামূল্যে")}</span>
        <nav aria-label={tx("Public links", "পাবলিক লিংক")}>
          <Link href="/flow">{tx("System flow", "সিস্টেম ফ্লো")}</Link>
          <Link href="/request">{tx("Request blood", "রক্তের আবেদন")}</Link>
          <Link href="/faq">{tx("FAQ", "সচরাচর প্রশ্ন")}</Link>
          <Link href="/staff">{tx("Hospital staff", "হাসপাতাল স্টাফ")}</Link>
        </nav>
      </div>
      <div className="container" style={{ marginTop: 8 }}>
        <span className="small">{tx("Operations & Hospital Tools", "অপারেশন ও হাসপাতাল টুলস")}</span>
        <nav aria-label={tx("Operations links", "অপারেশন লিংক")}>
          <Link href="/rider" className="small">{tx("Rider", "রাইডার")}</Link>
          <Link href="/ops" className="small">{tx("Ops desk", "অপস ডেস্ক")}</Link>
          <Link href="/leader" className="small">{tx("Circle leader", "সার্কেল লিডার")}</Link>
          <Link href="/posters" className="small">{tx("QR posters", "QR পোস্টার")}</Link>
          <Link href="/admin" className="small">{tx("Admin", "অ্যাডমিন")}</Link>
        </nav>
      </div>
    </footer>
  );
}
