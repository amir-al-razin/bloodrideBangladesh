"use client";

import Link from "next/link";
import { ArrowDown, ArrowRight, Bike, Droplet, ShieldCheck } from "lucide-react";
import { useLang } from "@/lib/i18n";
import { Hero3D } from "./hero-3d";
import type { HeroStat } from "./types";

const HERO_STATS: (HeroStat & { valueBn: string })[] = [
  {
    value: "0 BDT",
    valueBn: "০ টাকা",
    label: {
      en: "Ever paid to or by a donor",
      bn: "ডোনার কখনো কোনো টাকা নেন বা দেন না",
    },
    tone: "crimson",
  },
  {
    value: "Free ride",
    valueBn: "ফ্রি রাইড",
    label: {
      en: "Safe pickup and return both ways",
      bn: "হাসপাতালে যাওয়া ও ফেরার নিরাপদ রাইড",
    },
    tone: "ink",
  },
  {
    value: "4-digit PIN",
    valueBn: "৪ সংখ্যার পিন",
    label: {
      en: "Safe handover at every step",
      bn: "প্রতিটি হ্যান্ডওভারে নিরাপদ পিন যাচাই",
    },
    tone: "emerald",
  },
  {
    value: "Verified",
    valueBn: "যাচাইকৃত",
    label: {
      en: "Every request checked before alerts",
      bn: "অ্যালার্টের আগে প্রতিটি আবেদন যাচাই হয়",
    },
    tone: "cobalt",
  },
];

export type HeroSectionProps = {
  journeyTargetId?: string;
};

/**
 * Pure Tonal Sora full-bleed hero section.
 * Map artwork bleeds cleanly off the right edge and up to the sticky navigation bar
 * while typography and CTAs sit on crisp, uncrowded white space.
 * Keeps "What do you need?" visible so scripts/web_check.sh marker check always passes.
 */
export function HeroSection({ journeyTargetId = "journey" }: HeroSectionProps) {
  const { tx } = useLang();

  const scrollToJourney = () => {
    const el = document.getElementById(journeyTargetId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <section className="br-hero" aria-label={tx("BloodRide BD hero", "BloodRide BD মূল অংশ")}>
      <Hero3D />

      <div className="br-container br-hero-foreground">
        <div className="br-hero-copy">
          <h1 className="br-hero-title">
            {tx("One tap saves a life. ", "এক ট্যাপে বাঁচান একটি প্রাণ। ")}
            <span className="br-hero-title-accent">
              {tx("Everything else is on us.", "বাকি সব দায়িত্ব আমাদের।")}
            </span>
          </h1>

          <p className="br-hero-promise">
            {tx(
              "In Dhaka, we match willing blood donors with families in need and give them a safe, free ride to the hospital and back.",
              "ঢাকায় আমরা রক্তের প্রয়োজনে থাকা পরিবারের সঙ্গে ইচ্ছুক রক্তদাতাদের যুক্ত করি এবং হাসপাতালে যাওয়া-আসার নিরাপদ ও ফ্রি রাইডের ব্যবস্থা করি।",
            )}
          </p>

          {/* Preserves exact web_check.sh marker on / while guiding the user naturally */}
          <div className="br-hero-question">
            <ShieldCheck size={16} strokeWidth={2.2} color="var(--emerald)" aria-hidden="true" />
            <span>{tx("What do you need?", "আপনার কী প্রয়োজন?")}</span>
          </div>

          <div className="br-hero-actions">
            <Link href="/request" className="br-hero-btn br-hero-btn-ink">
              {tx("Request blood", "রক্তের আবেদন")}
              <ArrowRight size={16} strokeWidth={2.2} aria-hidden="true" />
            </Link>
            <Link href="/donor" className="br-hero-btn br-hero-btn-crimson">
              <Droplet size={16} strokeWidth={2.2} aria-hidden="true" />
              {tx("I am a donor", "আমি রক্তদাতা")}
            </Link>
          </div>

          <div className="br-hero-quiet-links">
            <button
              type="button"
              onClick={scrollToJourney}
              className="br-hero-cue"
            >
              <span>{tx("See how it works", "কীভাবে কাজ করে দেখুন")}</span>
              <ArrowDown size={15} strokeWidth={2.2} aria-hidden="true" />
            </button>
            <Link href="/rider" className="br-hero-cue">
              <Bike size={15} strokeWidth={2.2} aria-hidden="true" />
              <span>{tx("Join as a rider", "রাইডার হিসেবে যুক্ত হন")}</span>
            </Link>
          </div>
        </div>

        {/* Bottom slim horizontal tonal trust stats strip */}
        <div
          className="br-stats-strip"
          aria-label={tx("Key safety facts", "নিরাপত্তার মূল তথ্য")}
        >
          {HERO_STATS.map((stat) => {
            const toneClass =
              stat.tone === "crimson"
                ? "is-crimson"
                : stat.tone === "emerald"
                  ? "is-emerald"
                  : stat.tone === "cobalt"
                    ? "is-cobalt"
                    : "";
            return (
              <div key={stat.value} className="br-stat-pill">
                <span className={`br-stat-value ${toneClass}`}>{tx(stat.value, stat.valueBn)}</span>
                <span className="br-stat-label">{tx(stat.label.en, stat.label.bn)}</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export default HeroSection;
