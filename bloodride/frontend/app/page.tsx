"use client";

import "@/components/landing/landing.css";
import { useLang } from "@/lib/i18n";
import { SmoothScroll, ScrollProgressRail } from "@/components/landing/smooth-scroll";
import { HeroSection } from "@/components/landing/hero-section";
import { StoryScrolly } from "@/components/landing/story-scrolly";
import { DhakaMapSim } from "@/components/landing/dhaka-map-sim";
import { RoleBenefits } from "@/components/landing/role-benefits";
import { TrustVault } from "@/components/landing/trust-vault";
import { ClosingCta } from "@/components/landing/closing-cta";

const CHAPTERS = [
  { id: "journey", en: "Journey", bn: "যাত্রাপথ" },
  { id: "live-map", en: "Live map", bn: "লাইভ ম্যাপ" },
  { id: "roles", en: "For every role", bn: "সবার জন্য" },
  { id: "safety", en: "Try the locks", bn: "নিরাপত্তা পরীক্ষা" },
] as const;

export default function Home() {
  const { tx } = useLang();

  return (
    <SmoothScroll>
      <ScrollProgressRail />
      <main className="br-landing" style={{ paddingTop: 0, paddingBottom: 0 }}>
        <HeroSection journeyTargetId="journey" />

        <div className="br-chapter-bar">
          <div className="br-container">
            <nav
              className="br-chapter-nav"
              aria-label={tx("Jump to section", "অংশে যান")}
            >
              {CHAPTERS.map((chapter) => (
                <a
                  key={chapter.id}
                  href={`#${chapter.id}`}
                  className="br-chapter-pill"
                >
                  {tx(chapter.en, chapter.bn)}
                </a>
              ))}
            </nav>
          </div>
        </div>

        <StoryScrolly />
        <DhakaMapSim />
        <RoleBenefits />
        <TrustVault />
        <ClosingCta />
      </main>
    </SmoothScroll>
  );
}
