"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowDown, ArrowRight, Droplet, Hospital, ShieldCheck } from "lucide-react";
import { useLang } from "@/lib/i18n";
import { Hero3D } from "./hero-3d";
import type { HeroStat } from "./types";

const HERO_STATS: HeroStat[] = [
  {
    value: "0 ৳",
    label: {
      en: "Ever paid to or by a donor",
      bn: "ডোনার কখনো কোনো টাকা নেন বা দেন না",
    },
    tone: "crimson",
  },
  {
    value: "4-digit",
    label: {
      en: "PIN proof at every handover",
      bn: "প্রতিটি হ্যান্ডওভারে ৪ সংখ্যার পিন প্রমাণ",
    },
    tone: "ink",
  },
  {
    value: "300m / 350m",
    label: {
      en: "Geofenced pickup & drop-off safety",
      bn: "জিওফেন্সড পিকআপ ও ড্রপ-অফ সুরক্ষা",
    },
    tone: "emerald",
  },
  {
    value: "6 roles",
    label: {
      en: "Working together in real time",
      bn: "একসঙ্গে রিয়েল-টাইমে কাজ করছে",
    },
    tone: "cobalt",
  },
];

const EASE_OUT = [0.16, 1, 0.3, 1] as const;

export type HeroSectionProps = {
  journeyTargetId?: string;
};

/**
 * Pure Tonal Sora full-bleed hero section.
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
      <div className="br-container">
        <div className="br-hero-grid">
          {/* Left copy & 3 instant action doors */}
          <motion.div
            className="br-hero-copy"
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: EASE_OUT }}
          >
            <h1 className="br-hero-title">
              {tx("One tap saves a life. ", "এক ট্যাপে বাঁচান একটি প্রাণ। ")}
              <span className="br-hero-title-accent">
                {tx("Everything else is on us.", "বাকি সব দায়িত্ব আমাদের।")}
              </span>
            </h1>

            <p className="br-hero-promise">
              {tx(
                "In Dhaka, a hospital approves your slip, nearby eligible donors are alerted, and a vetted rider brings them there and back safely.",
                "ঢাকায় হাসপাতাল আপনার স্লিপ যাচাই করে, কাছের উপযুক্ত ডোনারদের খবর যায়, আর যাচাই করা রাইডার তাদের নিরাপদে আনা-নেওয়া করেন।",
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
              <Link href="/staff" className="br-hero-btn br-hero-btn-b1">
                <Hospital size={16} strokeWidth={2.2} aria-hidden="true" />
                {tx("Hospital staff", "হাসপাতাল স্টাফ")}
              </Link>
            </div>

            <button
              type="button"
              onClick={scrollToJourney}
              className="br-hero-cue"
            >
              <span>{tx("See how it works", "কীভাবে কাজ করে দেখুন")}</span>
              <ArrowDown size={15} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </motion.div>

          {/* Right interactive 3D WebGL Dhaka diorama */}
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.72, delay: 0.08, ease: EASE_OUT }}
          >
            <Hero3D />
          </motion.div>
        </div>

        {/* Bottom slim horizontal tonal trust stats strip */}
        <motion.div
          className="br-stats-strip"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.65, delay: 0.16, ease: EASE_OUT }}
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
                <span className={`br-stat-value ${toneClass}`}>{stat.value}</span>
                <span className="br-stat-label">{tx(stat.label.en, stat.label.bn)}</span>
              </div>
            );
          })}
        </motion.div>
      </div>
    </section>
  );
}

export default HeroSection;
