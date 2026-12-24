"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLang } from "@/lib/i18n";
import { StoryIllustration, StoryIllustrationStyles } from "./story-illustrations";

type StoryStep = {
  n: number;
  code: string;
  actorEn: string;
  actorBn: string;
  titleEn: string;
  titleBn: string;
  bodyEn: string;
  bodyBn: string;
  protectEn: string;
  protectBn: string;
  fallbackEn: string;
  fallbackBn: string;
};

const STORY_STEPS: StoryStep[] = [
  {
    n: 1,
    code: "01",
    actorEn: "Family",
    actorBn: "পরিবার",
    titleEn: "Snap the doctor's slip in 30 seconds",
    titleBn: "৩০ সেকেন্ডে ডাক্তারের স্লিপের ছবি তুলুন",
    bodyEn:
      "Take a clear photo of the blood request slip right from your phone and pick the hospital. You get one private locked link to watch every update without posting your phone number online.",
    bodyBn:
      "ফোন থেকেই ডাক্তারের রক্তের স্লিপের পরিষ্কার ছবি তুলে হাসপাতাল বেছে নিন। ফেসবুকে নম্বর না দিয়েই একটি ব্যক্তিগত লিংকে সব আপডেট দেখতে পারবেন।",
    protectEn: "Your family's number stays private behind a locked tracking link.",
    protectBn: "একটি ব্যক্তিগত লক করা লিংকে আপনার পরিবারের নম্বর গোপন থাকে।",
    fallbackEn: "Blurry photo? Staff politely ask for a clearer retake in minutes.",
    fallbackBn: "ছবি ঝাপসা হলে স্টাফ কয়েক মিনিটেই পরিষ্কার ছবি তুলতে জানান।",
  },
  {
    n: 2,
    code: "02",
    actorEn: "Blood bank staff",
    actorBn: "ব্লাড ব্যাংক স্টাফ",
    titleEn: "A real person checks the slip before any alert",
    titleBn: "মানুষ স্লিপ যাচাই না করা পর্যন্ত কোনো অ্যালার্ট যায় না",
    bodyEn:
      "The hospital blood bank staff reviews the slip photo first so fake requests never waste a donor's time. If shelf blood is ready they issue it right away, or else they unlock the nearby donor search.",
    bodyBn:
      "ব্লাড ব্যাংকের একজন স্টাফ আগে স্লিপটি দেখেন যাতে ভুয়া অনুরোধে ডোনারের সময় নষ্ট না হয়। স্টকে রক্ত থাকলে সাথে সাথেই দেন, নইলে কাছের ডোনার খোঁজা শুরু হয়।",
    protectEn: "No automatic approval. A real hospital staff member decides.",
    protectBn: "স্বয়ংক্রিয় অনুমোদন নেই। হাসপাতালের স্টাফ নিজে সিদ্ধান্ত নেন।",
    fallbackEn: "If stock exists, you skip waiting for a donor completely.",
    fallbackBn: "স্টকে রক্ত থাকলে ডোনারের জন্য অপেক্ষাই করতে হয় না।",
  },
  {
    n: 3,
    code: "03",
    actorEn: "Nearby search rings",
    actorBn: "কাছাকাছি খোঁজার বৃত্ত",
    titleEn: "Search rings widen gently across Dhaka",
    titleBn: "ঢাকার ওপর বৃত্ত ধীরে ধীরে বড় হয়ে ডোনার খোঁজে",
    bodyEn:
      "Instant phone alerts reach matching donors in widening rings: 5 km, 10 km, 20 km, then 35 km. Trusted campus and club circles get the first look before widening further.",
    bodyBn:
      "৫ কিমি থেকে শুরু করে ১০, ২০ ও ৩৫ কিমি পর্যন্ত বৃত্ত বড় হয়ে মিল থাকা ডোনারদের ফোনে অ্যালার্ট যায়। আগে পরিচিত ক্যাম্পাস ও ক্লাব সার্কেলে জানানো হয়।",
    protectEn: "Only donors rested 90+ days and marked available receive alerts.",
    protectBn: "শুধু ৯০+ দিন বিশ্রাম নেওয়া ও প্রস্তুত ডোনাররাই অ্যালার্ট পান।",
    fallbackEn: "Too quiet nearby? Rings keep widening automatically up to 35 km.",
    fallbackBn: "কাছে সাড়া না পেলে বৃত্ত নিজেই ৩৫ কিমি পর্যন্ত বড় হয়।",
  },
  {
    n: 4,
    code: "04",
    actorEn: "Donor",
    actorBn: "রক্তদাতা",
    titleEn: "One-tap yes with a quick health check",
    titleBn: "দুটি স্বাস্থ্য প্রশ্নে টিক দিয়ে এক ট্যাপে হ্যাঁ বলুন",
    bodyEn:
      "A donor sees the hospital and distance, answers two short safety checks, and taps yes. The very first eligible donor locks the slot so nobody travels twice for the same unit.",
    bodyBn:
      "ডোনার হাসপাতাল ও দূরত্ব দেখে দুটি ছোট স্বাস্থ্য প্রশ্নের উত্তর দেন এবং এক ট্যাপে হ্যাঁ বলেন। প্রথম উপযুক্ত ডোনারের জন্যই স্লটটি লক হয়।",
    protectEn: "One active mission per donor, and health rules lock the slot automatically.",
    protectBn: "একজন ডোনারের একটিই সক্রিয় মিশন থাকে এবং স্বাস্থ্য নিয়ম স্বয়ংক্রিয়ভাবে যাচাই হয়।",
    fallbackEn: "If someone accepts first, others see \"Already covered\" right away.",
    fallbackBn: "কেউ আগে নিয়ে নিলে বাকিরা সাথে সাথেই তা দেখতে পান।",
  },
  {
    n: 5,
    code: "05",
    actorEn: "Vetted rider",
    actorBn: "যাচাইকৃত রাইডার",
    titleEn: "A vetted rider heads over with a spare helmet",
    titleBn: "অতিরিক্ত হেলমেট নিয়ে যাচাইকৃত রাইডার রওনা হন",
    bodyEn:
      "Once a donor says yes, a vetted motorbike rider confirms the safety checklist: spare helmet packed and phone charged. Only that assigned rider can tap to call during pickup.",
    bodyBn:
      "ডোনার হ্যাঁ বললেই একজন যাচাইকৃত রাইডার অতিরিক্ত হেলমেট ও ফোনের চার্জ নিশ্চিত করে রওনা হন। শুধু এই রাইডারই পিকআপের সময় এক ট্যাপে কল করতে পারেন।",
    protectEn: "Families never see the donor's phone number. Only live screen updates.",
    protectBn: "পরিবার কখনো ডোনারের ফোন নম্বর দেখে না, শুধু লাইভ আপডেট পায়।",
    fallbackEn: "Rider unavailable? The trip immediately reopens to nearby standby riders.",
    fallbackBn: "রাইডার না পারলে সাথে সাথেই কাছের অন্য রাইডারের কাছে ট্রিপটি চলে যায়।",
  },
  {
    n: 6,
    code: "06",
    actorEn: "Rider & donor",
    actorBn: "রাইডার ও ডোনার",
    titleEn: "4-digit code check right at the pickup spot",
    titleBn: "পিকআপ স্পটে ৪ সংখ্যার কোড মিলিয়ে যাত্রা শুরু",
    bodyEn:
      "The donor reads a 4-digit code from their phone. The rider can enter it only when standing inside the 300 m circle around the pickup point, proving the right donor got on the right bike.",
    bodyBn:
      "ডোনার নিজের ফোনে থাকা ৪ সংখ্যার কোডটি বলেন। পিকআপ পয়েন্টের ৩০০ মিটারের ভেতর থাকলেই রাইডার কোডটি বসাতে পারেন, তাই ভুল ব্যক্তির সাথে যাত্রা হয় না।",
    protectEn: "The donor's call number vanishes automatically right after pickup.",
    protectBn: "পিকআপ নিশ্চিত হলেই ডোনারের ফোন নম্বর নিজে থেকেই মুছে যায়।",
    fallbackEn: "Too many wrong codes? The screen locks and human ops steps in.",
    fallbackBn: "বারবার ভুল কোড দিলে স্ক্রিন লক হয় এবং অপস টিম সাহায্য করে।",
  },
  {
    n: 7,
    code: "07",
    actorEn: "Hospital counter",
    actorBn: "হাসপাতাল কাউন্টার",
    titleEn: "Simple verdict and a calm 20-minute rest",
    titleBn: "সহজ ৩টি বাটনে ফলাফল ও ২০ মিনিটের বিশ্রাম",
    bodyEn:
      "At the blood bank counter, staff press one of three simple buttons: Donated, Not today, or Can't accept. No disease names are ever typed or saved anywhere in the system.",
    bodyBn:
      "কাউন্টারে স্টাফ শুধু তিনটি বাটনের একটি চাপেন: রক্তদান সম্পন্ন, আজ নয়, অথবা গ্রহণ করা যায়নি। কোথাও কোনো রোগের নাম লেখা বা সংরক্ষণ করা হয় না।",
    protectEn: "The 20-minute rest timer must finish before the ride home unlocks.",
    protectBn: "২০ মিনিটের বিশ্রাম শেষ না হওয়া পর্যন্ত বাসায় ফেরার রাইড শুরু হয় না।",
    fallbackEn: "If staff press \"Not today\", the donor still gets a safe ride home.",
    fallbackBn: "\"আজ নয়\" চাপলেও ডোনারের বাসায় ফেরার নিরাপদ রাইড নিশ্চিত থাকে।",
  },
  {
    n: 8,
    code: "08",
    actorEn: "Donor & rider",
    actorBn: "ডোনার ও রাইডার",
    titleEn: "Ride home, certificate, and next-day check-in",
    titleBn: "বাসায় ফেরা, রক্তদানের সনদ এবং পরদিন খোঁজ নেওয়া",
    bodyEn:
      "After resting with juice, the rider drops the donor safely back home. BloodRide sends a donation certificate and attendance letter automatically, then checks \"Feeling well?\" the next day.",
    bodyBn:
      "জুস ও বিশ্রামের পর রাইডার ডোনারকে নিরাপদে বাসায় পৌঁছে দেন। সাথে সাথেই রক্তদানের সনদ ও উপস্থিতির চিঠি যায় এবং পরদিন \"কেমন আছেন?\" জানতে চাওয়া হয়।",
    protectEn: "Blood is always free. The family only pays the ride fare, never the donor.",
    protectBn: "রক্ত সবসময় বিনামূল্যে। পরিবার শুধু রাইডের ভাড়া দেয়, ডোনারকে কখনো টাকা নয়।",
    fallbackEn: "Feel dizzy later? One tap alerts the human ops desk for follow-up.",
    fallbackBn: "পরে খারাপ লাগলে এক ট্যাপেই অপস ডেস্ককে জানানো যায়।",
  },
];

// Minimum distance advantage (px) a candidate card must win by before replacing the active step.
const HYSTERESIS_PX = 36;

export function StoryScrolly() {
  const { tx } = useLang();
  const [activeStep, setActiveStep] = useState(1);
  const [autoPlay, setAutoPlay] = useState(false);

  const sectionRef = useRef<HTMLElement | null>(null);
  const cardRefs = useRef<(HTMLElement | null)[]>([]);
  const activeStepRef = useRef(1);
  const ignoreScrollUntilRef = useRef(0);
  const autoPlayRef = useRef(false);

  useEffect(() => {
    activeStepRef.current = activeStep;
  }, [activeStep]);

  useEffect(() => {
    autoPlayRef.current = autoPlay;
  }, [autoPlay]);

  // Single passive rAF-throttled scroll listener picks the card closest to 40% viewport height.
  // Hysteresis prevents back-and-forth flip-flopping on borderline scroll positions.
  useEffect(() => {
    if (typeof window === "undefined") return;

    let rafId = 0;

    const evaluate = () => {
      rafId = 0;

      // Ignore scroll events during programmatic click-scroll animation.
      if (Date.now() < ignoreScrollUntilRef.current) return;

      const section = sectionRef.current;
      if (!section) return;
      const sectionRect = section.getBoundingClientRect();

      // If the user scrolled past #journey while auto-play was on, pause cleanly.
      if (autoPlayRef.current && (sectionRect.bottom < 120 || sectionRect.top > window.innerHeight)) {
        setAutoPlay(false);
      }

      const readingY = window.innerHeight * 0.4;
      let bestStep = activeStepRef.current;
      let bestDist = Infinity;
      let currentDist = Infinity;

      for (let i = 0; i < cardRefs.current.length; i++) {
        const el = cardRefs.current[i];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        const centerY = rect.top + rect.height / 2;
        const dist = Math.abs(centerY - readingY);
        const stepNum = i + 1;
        if (stepNum === activeStepRef.current) {
          currentDist = dist;
        }
        if (dist < bestDist) {
          bestDist = dist;
          bestStep = stepNum;
        }
      }

      if (bestStep !== activeStepRef.current && bestDist + HYSTERESIS_PX < currentDist) {
        activeStepRef.current = bestStep;
        setActiveStep(bestStep);
      }
    };

    const schedule = () => {
      if (Date.now() >= ignoreScrollUntilRef.current && autoPlayRef.current) {
        setAutoPlay(false);
      }
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(evaluate);
    };

    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });

    // Run once on mount in case user landed mid-section.
    evaluate();

    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Optional auto-play scrubber loop (disabled under prefers-reduced-motion)
  useEffect(() => {
    if (!autoPlay) return;
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    const timer = window.setInterval(() => {
      setActiveStep((prev) => {
        const next = prev >= STORY_STEPS.length ? 1 : prev + 1;
        activeStepRef.current = next;
        return next;
      });
    }, 3600);
    return () => window.clearInterval(timer);
  }, [autoPlay]);

  const jumpToStep = useCallback((stepNum: number, scrollCard = false) => {
    const clamped = Math.max(1, Math.min(STORY_STEPS.length, stepNum));
    activeStepRef.current = clamped;
    setActiveStep(clamped);
    setAutoPlay(false);
    if (scrollCard) {
      const target = cardRefs.current[clamped - 1];
      if (target) {
        ignoreScrollUntilRef.current = Date.now() + 900;
        target.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }, []);

  const current = STORY_STEPS[activeStep - 1] ?? STORY_STEPS[0];

  return (
    <section
      id="journey"
      ref={sectionRef}
      className="br-story-section"
      aria-labelledby="br-story-heading"
    >
      <StoryIllustrationStyles />
      <style>{`
        .br-story-section {
          padding: 72px 0;
          background: var(--paper, #ffffff);
        }
        .br-story-inner {
          max-width: 1120px;
          margin: 0 auto;
          padding: 0 24px;
        }
        .br-story-head {
          max-width: 680px;
          margin-bottom: 28px;
        }
        .br-story-eyebrow {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          font-size: 0.875rem;
          font-weight: 700;
          color: var(--crimson, #be123c);
          margin-bottom: 10px;
        }
        .br-story-title {
          font-family: var(--font-sora), var(--font-bangla), system-ui, sans-serif;
          font-size: clamp(1.65rem, 3vw, 2.35rem);
          font-weight: 700;
          line-height: 1.12;
          letter-spacing: -0.025em;
          color: var(--ink, #0a0d12);
        }
        .br-story-sub {
          margin-top: 12px;
          font-size: 1rem;
          line-height: 1.58;
          color: var(--muted, #525b6c);
        }

        /* P1 slim step scrubber */
        .br-story-controls {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 32px;
        }
        .br-story-track {
          display: inline-flex;
          flex-wrap: nowrap;
          gap: 4px;
          padding: 5px;
          border-radius: 999px;
          background: var(--stone, #f2f4f7);
          overflow-x: auto;
          max-width: 100%;
          -webkit-overflow-scrolling: touch;
        }
        .br-story-pill {
          appearance: none;
          border: 0;
          min-width: 44px;
          min-height: 40px;
          padding: 0 12px;
          border-radius: 999px;
          background: transparent;
          color: var(--ink-2, #28303f);
          font-family: var(--font-mono), var(--font-bangla), ui-monospace, monospace;
          font-size: 0.875rem;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
          cursor: pointer;
          flex: none;
          transition: background-color 0.16s ease, color 0.16s ease;
        }
        .br-story-pill:hover {
          background: #dfe4ee;
        }
        .br-story-pill.on {
          background: var(--ink, #0a0d12);
          color: #ffffff;
        }
        .br-story-pill:focus-visible {
          outline: 2px solid var(--crimson, #be123c);
          outline-offset: 2px;
        }
        .br-story-actions {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }
        .br-story-btn {
          appearance: none;
          border: 0;
          min-height: 42px;
          padding: 8px 16px;
          border-radius: 999px;
          background: var(--input-bg, #eef0f5);
          color: var(--ink, #0a0d12);
          font-family: var(--font-dm), var(--font-bangla), system-ui, sans-serif;
          font-size: 0.875rem;
          font-weight: 600;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          transition: background-color 0.16s ease, color 0.16s ease;
        }
        .br-story-btn:hover:not(:disabled) {
          background: var(--ink, #0a0d12);
          color: #ffffff;
        }
        .br-story-btn:disabled {
          opacity: 0.4;
          cursor: not-allowed;
        }
        .br-story-btn.active {
          background: var(--crimson, #be123c);
          color: #ffffff;
        }
        .br-story-btn:focus-visible {
          outline: 2px solid var(--crimson, #be123c);
          outline-offset: 2px;
        }

        /* Split-screen layout */
        .br-story-grid {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr);
          gap: 36px;
          align-items: start;
        }
        .br-story-list {
          display: flex;
          flex-direction: column;
          gap: 20px;
        }
        /* Strictly zero layout/height/transform change between active & inactive states */
        .br-story-card {
          background: var(--stone, #f2f4f7);
          border: 0;
          border-radius: 18px;
          padding: 26px;
          cursor: pointer;
          transition: background-color 0.2s ease, color 0.2s ease;
          scroll-margin-top: 120px;
        }
        .br-story-card:hover {
          background: #eaedf2;
        }
        .br-story-card.on {
          background: var(--ink, #0a0d12);
          color: #ffffff;
        }
        .br-story-card-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 14px;
        }
        .br-story-num {
          font-family: var(--font-mono), var(--font-bangla), ui-monospace, monospace;
          font-size: 0.875rem;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
          padding: 4px 11px;
          border-radius: 999px;
          background: #ffffff;
          color: var(--ink, #0a0d12);
          transition: background-color 0.2s ease, color 0.2s ease;
        }
        .br-story-card.on .br-story-num {
          background: var(--crimson, #be123c);
          color: #ffffff;
        }
        .br-story-actor {
          font-size: 0.8125rem;
          font-weight: 600;
          color: var(--muted, #525b6c);
          transition: color 0.2s ease;
        }
        .br-story-card.on .br-story-actor {
          color: var(--dark-muted, #b4bdd0);
        }
        .br-story-card-title {
          font-family: var(--font-sora), var(--font-bangla), system-ui, sans-serif;
          font-size: 1.2rem;
          font-weight: 700;
          line-height: 1.25;
          letter-spacing: -0.015em;
          color: var(--ink, #0a0d12);
          transition: color 0.2s ease;
        }
        .br-story-card.on .br-story-card-title {
          color: #ffffff;
        }
        .br-story-card-body {
          margin-top: 10px;
          font-size: 0.9375rem;
          line-height: 1.58;
          color: var(--ink-2, #28303f);
          transition: color 0.2s ease;
        }
        .br-story-card.on .br-story-card-body {
          color: #d7deeb;
        }
        .br-story-chips {
          margin-top: 16px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .br-story-chip {
          border-radius: 12px;
          padding: 10px 13px;
          font-size: 0.8125rem;
          line-height: 1.48;
          font-weight: 500;
          transition: background-color 0.2s ease, color 0.2s ease;
        }
        .br-story-chip strong {
          font-weight: 700;
          display: block;
          margin-bottom: 2px;
        }
        .br-story-chip.protect {
          background: var(--emerald-tint, #dcfce7);
          color: #0f5132;
        }
        .br-story-card.on .br-story-chip.protect {
          background: rgba(19, 121, 59, 0.28);
          color: #a7f3d0;
        }
        .br-story-chip.fallback {
          background: #ffffff;
          color: var(--ink-2, #28303f);
        }
        .br-story-card.on .br-story-chip.fallback {
          background: rgba(255, 255, 255, 0.1);
          color: #e2e6ee;
        }

        /* Inline mobile illustration (hidden on desktop) */
        .br-story-mobile-art {
          display: none;
          margin-bottom: 18px;
        }

        /* Sticky right stage (desktop) - pure opacity cross-fade stack, zero remount flash */
        .br-story-stage-wrap {
          position: sticky;
          top: 96px;
        }
        .br-story-stage {
          background: var(--stone, #f2f4f7);
          border-radius: 22px;
          padding: 24px;
        }
        .br-story-stage-stack {
          display: grid;
        }
        .br-story-stage-layer {
          grid-area: 1 / 1;
          opacity: 0;
          pointer-events: none;
          transition: opacity 0.22s ease;
        }
        .br-story-stage-layer.is-active {
          opacity: 1;
          pointer-events: auto;
        }
        .br-story-stage-meta {
          margin-top: 18px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
        }
        .br-story-stage-title {
          font-family: var(--font-sora), var(--font-bangla), system-ui, sans-serif;
          font-size: 1rem;
          font-weight: 700;
          color: var(--ink, #0a0d12);
        }
        .br-story-stage-count {
          font-family: var(--font-mono), var(--font-bangla), ui-monospace, monospace;
          font-size: 0.8125rem;
          font-weight: 700;
          color: var(--muted, #525b6c);
          font-variant-numeric: tabular-nums;
        }
        .br-story-progress {
          margin-top: 12px;
          height: 5px;
          width: 100%;
          border-radius: 999px;
          background: #dfe4ee;
          overflow: hidden;
        }
        .br-story-progress-fill {
          height: 100%;
          width: 100%;
          border-radius: 999px;
          background: var(--crimson, #be123c);
          transform-origin: 0% 50%;
          transition: transform 0.28s cubic-bezier(0.16, 1, 0.3, 1);
        }

        /* Bangla typographic safety */
        :lang(bn) .br-story-title,
        :lang(bn) .br-story-card-title {
          line-height: 1.34;
          letter-spacing: 0;
        }
        :lang(bn) .br-story-chip,
        :lang(bn) .br-story-btn {
          line-height: 1.5;
        }

        @media (max-width: 959px) {
          .br-story-section {
            padding: 52px 0;
          }
          .br-story-inner {
            padding: 0 16px;
          }
          .br-story-grid {
            grid-template-columns: 1fr;
            gap: 18px;
          }
          .br-story-stage-wrap {
            display: none;
          }
          .br-story-mobile-art {
            display: block;
          }
          .br-story-card {
            padding: 20px;
          }
          .br-story-controls {
            flex-direction: column;
            align-items: stretch;
          }
          .br-story-track {
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            width: 100%;
            border-radius: 20px;
            padding: 6px;
            gap: 6px;
            overflow-x: visible;
          }
          .br-story-pill {
            min-width: 0;
            min-height: 44px;
            padding: 0 8px;
            border-radius: 14px;
          }
          .br-story-actions {
            display: grid;
            grid-template-columns: repeat(3, minmax(0, 1fr));
            width: 100%;
            gap: 8px;
          }
          .br-story-btn {
            min-height: 44px;
            padding: 8px 10px;
            justify-content: center;
            text-align: center;
            white-space: nowrap;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .br-story-stage-layer,
          .br-story-card,
          .br-story-progress-fill {
            transition: none !important;
          }
        }
      `}</style>

      <div className="br-story-inner">
        <div className="br-story-head">
          <div className="br-story-eyebrow">
            {tx("How one request works", "একটি অনুরোধ যেভাবে কাজ করে")}
          </div>
          <h2 id="br-story-heading" className="br-story-title">
            {tx(
              "Eight clear steps from slip photo to safe ride home",
              "স্লিপের ছবি থেকে নিরাপদে বাসায় ফেরা পর্যন্ত ৮টি সহজ ধাপ",
            )}
          </h2>
          <p className="br-story-sub">
            {tx(
              "Scroll through the story or tap any step number to see who acts, what protects you, and what happens if something goes wrong.",
              "নিচে স্ক্রল করুন অথবা যেকোনো ধাপে ট্যাপ করুন: কে কাজ করে, আপনার সুরক্ষা কী, আর কোনো সমস্যা হলে কী হয় সবই পরিষ্কারভাবে দেখানো আছে।",
            )}
          </p>
        </div>

        {/* Slim step scrubber */}
        <div className="br-story-controls">
          <div className="br-story-track" role="tablist" aria-label={tx("Journey steps", "যাত্রার ধাপ")}>
            {STORY_STEPS.map((s) => {
              const isOn = s.n === activeStep;
              return (
                <button
                  key={s.n}
                  type="button"
                  role="tab"
                  aria-selected={isOn}
                  className={`br-story-pill ${isOn ? "on" : ""}`}
                  onClick={() => jumpToStep(s.n, true)}
                >
                  {s.code}
                </button>
              );
            })}
          </div>
          <div className="br-story-actions">
            <button
              type="button"
              className="br-story-btn"
              disabled={activeStep <= 1}
              onClick={() => jumpToStep(activeStep - 1, true)}
            >
              {tx("Previous", "আগের ধাপ")}
            </button>
            <button
              type="button"
              className="br-story-btn"
              disabled={activeStep >= STORY_STEPS.length}
              onClick={() => jumpToStep(activeStep + 1, true)}
            >
              {tx("Next", "পরের ধাপ")}
            </button>
            <button
              type="button"
              className={`br-story-btn ${autoPlay ? "active" : ""}`}
              aria-pressed={autoPlay}
              onClick={() => setAutoPlay((v) => !v)}
            >
              {autoPlay ? tx("Pause", "থামান") : tx("Auto-play", "অটো-প্লে")}
            </button>
          </div>
        </div>

        <div className="br-story-grid">
          {/* Left column: 8 scrolling cards */}
          <div className="br-story-list">
            {STORY_STEPS.map((step, idx) => {
              const isActive = step.n === activeStep;
              return (
                <article
                  key={step.n}
                  ref={(el) => {
                    cardRefs.current[idx] = el;
                  }}
                  data-step={step.n}
                  className={`br-story-card ${isActive ? "on" : ""}`}
                  onClick={() => jumpToStep(step.n, false)}
                >
                  <div className="br-story-mobile-art">
                    <StoryIllustration step={step.n} active={isActive} hideStyles />
                  </div>

                  <div className="br-story-card-top">
                    <span className="br-story-num">{step.code}</span>
                    <span className="br-story-actor">{tx(step.actorEn, step.actorBn)}</span>
                  </div>

                  <h3 className="br-story-card-title">{tx(step.titleEn, step.titleBn)}</h3>
                  <p className="br-story-card-body">{tx(step.bodyEn, step.bodyBn)}</p>

                  <div className="br-story-chips">
                    <div className="br-story-chip protect">
                      <strong>{tx("What protects you here", "এখানে আপনার সুরক্ষা")}</strong>
                      {tx(step.protectEn, step.protectBn)}
                    </div>
                    <div className="br-story-chip fallback">
                      <strong>{tx("If something goes wrong", "কোনো সমস্যা হলে")}</strong>
                      {tx(step.fallbackEn, step.fallbackBn)}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Right column: sticky stage with pure cross-fade stack */}
          <aside className="br-story-stage-wrap" aria-live="polite">
            <div className="br-story-stage">
              <div className="br-story-stage-stack">
                {STORY_STEPS.map((step) => {
                  const isActive = step.n === activeStep;
                  return (
                    <div
                      key={step.n}
                      className={`br-story-stage-layer ${isActive ? "is-active" : ""}`}
                      aria-hidden={!isActive}
                    >
                      <StoryIllustration step={step.n} active={isActive} hideStyles />
                    </div>
                  );
                })}
              </div>

              <div className="br-story-stage-meta">
                <div className="br-story-stage-title">
                  {current.code} · {tx(current.actorEn, current.actorBn)}
                </div>
                <div className="br-story-stage-count">
                  {current.n} / {STORY_STEPS.length}
                </div>
              </div>

              <div className="br-story-progress" aria-hidden="true">
                <div
                  className="br-story-progress-fill"
                  style={{ transform: `scaleX(${activeStep / STORY_STEPS.length})` }}
                />
              </div>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}
