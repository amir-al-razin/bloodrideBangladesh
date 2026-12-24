"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useLang } from "@/lib/i18n";

type HospitalId = "dmch" | "bmu" | "square" | "umch";

type Point = { x: number; y: number };

// Real-world geographic projection into SVG viewBox 0 0 880 500
// Bounds: lng 90.352..90.466, lat 23.706..23.816
function project(lng: number, lat: number): Point {
  const x = 40 + ((lng - 90.352) / 0.114) * 800;
  const y = 460 - ((lat - 23.706) / 0.11) * 420;
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
}

type Scenario = {
  id: HospitalId;
  shortEn: string;
  shortBn: string;
  nameEn: string;
  nameBn: string;
  areaEn: string;
  areaBn: string;
  bloodGroup: string;
  pin: string;
  hospital: Point;
  donor: Point;
  donorAreaEn: string;
  donorAreaBn: string;
  riderStart: Point;
  riderAreaEn: string;
  riderAreaBn: string;
  routeToDonor: string;
  routeToHospital: string;
  routeReturn: string;
  tripKm: number;
};

function makeCurve(a: Point, b: Point, bendX = 0, bendY = 0): string {
  const cx = Math.round(((a.x + b.x) / 2 + bendX) * 10) / 10;
  const cy = Math.round(((a.y + b.y) / 2 + bendY) * 10) / 10;
  return `M ${a.x} ${a.y} Q ${cx} ${cy} ${b.x} ${b.y}`;
}

const DMCH_PT = project(90.3976, 23.7256);
const BMU_PT = project(90.3949, 23.7389);
const SQUARE_PT = project(90.3816, 23.7527);
const UMCH_PT = project(90.447, 23.7979);

const SCENARIOS: Scenario[] = [
  {
    id: "dmch",
    shortEn: "DMCH",
    shortBn: "ডিএমসিএইচ",
    nameEn: "Dhaka Medical College Hospital",
    nameBn: "ঢাকা মেডিকেল কলেজ হাসপাতাল",
    areaEn: "Bakshibazar",
    areaBn: "বকশীবাজার",
    bloodGroup: "O+",
    pin: "4829",
    hospital: DMCH_PT,
    donor: project(90.376, 23.745),
    donorAreaEn: "Dhanmondi",
    donorAreaBn: "ধানমন্ডি",
    riderStart: project(90.388, 23.756),
    riderAreaEn: "Panthapath",
    riderAreaBn: "পান্থপথ",
    routeToDonor: makeCurve(project(90.388, 23.756), project(90.376, 23.745), -18, 12),
    routeToHospital: makeCurve(project(90.376, 23.745), DMCH_PT, 26, 24),
    routeReturn: makeCurve(DMCH_PT, project(90.376, 23.745), -16, -24),
    tripKm: 3.4,
  },
  {
    id: "bmu",
    shortEn: "BMU",
    shortBn: "বিএমইউ",
    nameEn: "Bangladesh Medical University Hospital",
    nameBn: "বাংলাদেশ মেডিকেল বিশ্ববিদ্যালয় হাসপাতাল",
    areaEn: "Shahbagh",
    areaBn: "শাহবাগ",
    bloodGroup: "A-",
    pin: "6194",
    hospital: BMU_PT,
    donor: project(90.374, 23.746),
    donorAreaEn: "Dhanmondi",
    donorAreaBn: "ধানমন্ডি",
    riderStart: project(90.405, 23.754),
    riderAreaEn: "Hatirjheel",
    riderAreaBn: "হাতিরঝিল",
    routeToDonor: makeCurve(project(90.405, 23.754), project(90.374, 23.746), -12, -26),
    routeToHospital: makeCurve(project(90.374, 23.746), BMU_PT, 14, 18),
    routeReturn: makeCurve(BMU_PT, project(90.374, 23.746), -12, -22),
    tripKm: 2.8,
  },
  {
    id: "square",
    shortEn: "Square",
    shortBn: "স্কয়ার",
    nameEn: "Square Hospital",
    nameBn: "স্কয়ার হাসপাতাল",
    areaEn: "Panthapath",
    areaBn: "পান্থপথ",
    bloodGroup: "B+",
    pin: "3057",
    hospital: SQUARE_PT,
    donor: project(90.407, 23.792),
    donorAreaEn: "Banani",
    donorAreaBn: "বনানী",
    riderStart: project(90.398, 23.776),
    riderAreaEn: "Mohakhali",
    riderAreaBn: "মহাখালী",
    routeToDonor: makeCurve(project(90.398, 23.776), project(90.407, 23.792), -14, -10),
    routeToHospital: makeCurve(project(90.407, 23.792), SQUARE_PT, -32, -16),
    routeReturn: makeCurve(SQUARE_PT, project(90.407, 23.792), 34, 18),
    tripKm: 5.2,
  },
  {
    id: "umch",
    shortEn: "UMCH",
    shortBn: "ইউএমসিএইচ",
    nameEn: "United Medical College Hospital",
    nameBn: "ইউনাইটেড মেডিকেল কলেজ হাসপাতাল",
    areaEn: "Satarkul",
    areaBn: "সাতারকুল",
    bloodGroup: "AB+",
    pin: "7420",
    hospital: UMCH_PT,
    donor: project(90.417, 23.792),
    donorAreaEn: "Gulshan",
    donorAreaBn: "গুলশান",
    riderStart: project(90.425, 23.778),
    riderAreaEn: "Badda",
    riderAreaBn: "বাড্ডা",
    routeToDonor: makeCurve(project(90.425, 23.778), project(90.417, 23.792), -18, 6),
    routeToHospital: makeCurve(project(90.417, 23.792), UMCH_PT, 8, -28),
    routeReturn: makeCurve(UMCH_PT, project(90.417, 23.792), -6, 26),
    tripKm: 3.9,
  },
];

// Nearby donor pool dots around Dhaka
const DONOR_DOTS: (Point & { ring: number })[] = [
  { ...project(90.369, 23.751), ring: 1 },
  { ...project(90.379, 23.739), ring: 1 },
  { ...project(90.391, 23.732), ring: 1 },
  { ...project(90.402, 23.737), ring: 2 },
  { ...project(90.386, 23.762), ring: 2 },
  { ...project(90.411, 23.768), ring: 2 },
  { ...project(90.419, 23.781), ring: 3 },
  { ...project(90.405, 23.788), ring: 2 },
  { ...project(90.427, 23.796), ring: 3 },
  { ...project(90.439, 23.786), ring: 2 },
  { ...project(90.449, 23.774), ring: 3 },
  { ...project(90.364, 23.768), ring: 3 },
  { ...project(90.409, 23.723), ring: 2 },
  { ...project(90.431, 23.759), ring: 4 },
];

const AREA_LABELS: { en: string; bn: string; lng: number; lat: number }[] = [
  { en: "Dhanmondi", bn: "ধানমন্ডি", lng: 90.367, lat: 23.744 },
  { en: "Shahbagh", bn: "শাহবাগ", lng: 90.405, lat: 23.745 },
  { en: "Bakshibazar", bn: "বকশীবাজার", lng: 90.382, lat: 23.715 },
  { en: "Panthapath", bn: "পান্থপথ", lng: 90.379, lat: 23.759 },
  { en: "Banani", bn: "বনানী", lng: 90.404, lat: 23.799 },
  { en: "Gulshan", bn: "গুলশান", lng: 90.416, lat: 23.797 },
  { en: "Badda", bn: "বাড্ডা", lng: 90.427, lat: 23.777 },
  { en: "Satarkul", bn: "সাতারকুল", lng: 90.453, lat: 23.781 },
];

const PHASE_BOUNDS = [
  { id: 0, start: 0, end: 0.14, labelEn: "Slip received", labelBn: "স্লিপ এসেছে" },
  { id: 1, start: 0.14, end: 0.26, labelEn: "Staff approved", labelBn: "স্টাফ অনুমোদন" },
  { id: 2, start: 0.26, end: 0.44, labelEn: "Alert rings", labelBn: "খোঁজার বৃত্ত" },
  { id: 3, start: 0.44, end: 0.64, labelEn: "Rider sent", labelBn: "রাইডার পথে" },
  { id: 4, start: 0.64, end: 0.84, labelEn: "PIN verified", labelBn: "কোড যাচাই" },
  { id: 5, start: 0.84, end: 1.0, labelEn: "Rest & home", labelBn: "বিশ্রাম ও ফেরা" },
];

const TOTAL_DURATION_MS = 22000;

function getPhase(p: number): number {
  if (p < 0.14) return 0;
  if (p < 0.26) return 1;
  if (p < 0.44) return 2;
  if (p < 0.64) return 3;
  if (p < 0.84) return 4;
  return 5;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function subscribeReducedMotion(cb: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function getReducedMotion() {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function DhakaMapSim() {
  const { tx } = useLang();
  const prefersReduced = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotion,
    () => false,
  );
  const [hospitalId, setHospitalId] = useState<HospitalId>("dmch");
  const [progress, setProgress] = useState(0.08);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<1 | 2>(1);

  const effectivePlaying = playing && !prefersReduced;
  const effectiveProgress = prefersReduced && progress === 0.08 ? 0.68 : progress;

  const sectionRef = useRef<HTMLElement | null>(null);
  const toDonorRef = useRef<SVGPathElement | null>(null);
  const toHospitalRef = useRef<SVGPathElement | null>(null);
  const returnRef = useRef<SVGPathElement | null>(null);
  const puckRef = useRef<SVGGElement | null>(null);
  const ringOuterRef = useRef<SVGCircleElement | null>(null);
  const ringInnerRef = useRef<SVGCircleElement | null>(null);
  const ringLabelGroupRef = useRef<SVGGElement | null>(null);
  const ringLabelTextRef = useRef<SVGTextElement | null>(null);
  const lastTimeRef = useRef<number | null>(null);
  const progressRef = useRef<number>(effectiveProgress);
  const lastUiKeyRef = useRef<string>("");
  const [inView, setInView] = useState(false);

  const scenario = useMemo(
    () => SCENARIOS.find((s) => s.id === hospitalId) ?? SCENARIOS[0],
    [hospitalId],
  );

  // Keep progressRef synced when user clicks phase/hospital/replay controls.
  useEffect(() => {
    progressRef.current = progress;
  }, [progress]);

  // Pause animation completely whenever #live-map is scrolled offscreen or tab is hidden.
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }

    let isIntersecting = false;
    const syncVisibility = () => {
      setInView(isIntersecting && document.visibilityState !== "hidden");
    };

    const io = new IntersectionObserver(
      (entries) => {
        isIntersecting = entries.some((entry) => entry.isIntersecting);
        syncVisibility();
      },
      { threshold: 0.05 },
    );
    io.observe(el);
    document.addEventListener("visibilitychange", syncVisibility);

    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", syncVisibility);
    };
  }, []);

  // Helper to update moving puck & expanding rings directly via SVG refs (zero 60Hz React re-renders).
  const applyVisualProgress = useCallback(
    (p: number) => {
      const samplePath = (el: SVGPathElement | null, t: number, fallback: Point): Point => {
        if (!el) return fallback;
        try {
          const len = el.getTotalLength();
          if (len <= 0) return fallback;
          const pt = el.getPointAtLength(clamp01(t) * len);
          return { x: pt.x, y: pt.y };
        } catch {
          return fallback;
        }
      };

      const puckEl = puckRef.current;
      if (puckEl) {
        let next: Point = scenario.riderStart;
        if (p < 0.44) {
          next = scenario.riderStart;
        } else if (p < 0.64) {
          next = samplePath(toDonorRef.current, (p - 0.44) / 0.2, scenario.riderStart);
        } else if (p < 0.84) {
          next = samplePath(toHospitalRef.current, (p - 0.64) / 0.2, scenario.donor);
        } else if (p < 0.92) {
          next = scenario.hospital;
        } else {
          next = samplePath(returnRef.current, (p - 0.92) / 0.08, scenario.hospital);
        }
        puckEl.setAttribute("transform", `translate(${next.x.toFixed(1)}, ${next.y.toFixed(1)})`);
      }

      const ph = getPhase(p);
      const rp = ph < 2 ? 0 : ph === 2 ? clamp01((p - 0.26) / 0.18) : 1;
      if (ringOuterRef.current) {
        ringOuterRef.current.setAttribute("r", (28 + rp * 220).toFixed(1));
      }
      if (ringInnerRef.current) {
        ringInnerRef.current.setAttribute("r", (20 + rp * 125).toFixed(1));
      }
      if (ringLabelGroupRef.current && ringLabelTextRef.current) {
        const km = rp < 0.25 ? 5 : rp < 0.5 ? 10 : rp < 0.78 ? 20 : 35;
        ringLabelGroupRef.current.setAttribute(
          "transform",
          `translate(${scenario.hospital.x - 36}, ${(scenario.hospital.y - 42 - rp * 92).toFixed(1)})`,
        );
        ringLabelTextRef.current.textContent = `${km} km`;
      }
    },
    [scenario],
  );

  // Sync visual refs whenever discrete state / scenario / reduced-motion changes.
  useEffect(() => {
    applyVisualProgress(effectiveProgress);
  }, [effectiveProgress, applyVisualProgress]);

  // Main 60fps animation loop: runs ONLY when visible & playing.
  // Moves SVG refs directly every frame; calls React setProgress ONLY when discrete UI state changes.
  useEffect(() => {
    if (!effectivePlaying || !inView) {
      lastTimeRef.current = null;
      return;
    }
    let rafId = 0;

    const tick = (now: number) => {
      if (lastTimeRef.current == null) {
        lastTimeRef.current = now;
      }
      const delta = Math.min(64, now - lastTimeRef.current);
      lastTimeRef.current = now;

      let next = progressRef.current + (delta * speed) / TOTAL_DURATION_MS;
      if (next >= 1) next = 0;
      progressRef.current = next;

      applyVisualProgress(next);

      const ph = getPhase(next);
      const rp = ph < 2 ? 0 : ph === 2 ? clamp01((next - 0.26) / 0.18) : 1;
      const kmRing = rp < 0.25 ? 5 : rp < 0.5 ? 10 : rp < 0.78 ? 20 : 35;
      const tf =
        ph === 3
          ? clamp01((next - 0.44) / 0.2)
          : ph === 4
            ? clamp01((next - 0.64) / 0.2)
            : ph === 5
              ? clamp01((next - 0.92) / 0.08)
              : 0;
      const remKm = ph === 3 || ph === 4 ? Math.max(0.1, Number((scenario.tripKm * (1 - tf)).toFixed(1))) : 0;
      const restMin = ph === 5 ? Math.min(20, Math.round(clamp01((next - 0.84) / 0.08) * 20)) : 0;
      const pinHud = next >= 0.62 && next < 0.84;
      const done = next >= 0.97;
      const returning = ph === 5 && next >= 0.9;
      const uiKey = `${ph}|${kmRing}|${remKm}|${restMin}|${pinHud ? 1 : 0}|${done ? 1 : 0}|${returning ? 1 : 0}`;

      if (uiKey !== lastUiKeyRef.current) {
        lastUiKeyRef.current = uiKey;
        setProgress(next);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [effectivePlaying, inView, speed, scenario.tripKm, applyVisualProgress]);

  const selectHospital = useCallback((id: HospitalId) => {
    setHospitalId(id);
    setProgress(0.02);
    setPlaying(true);
  }, []);

  const jumpPhase = useCallback((phaseIndex: number) => {
    const target = PHASE_BOUNDS[phaseIndex]?.start ?? 0;
    setProgress(target + 0.02);
  }, []);

  const phase = getPhase(effectiveProgress);

  // Dynamic ring radius during widening search phase
  const ringProgress = phase < 2 ? 0 : phase === 2 ? clamp01((effectiveProgress - 0.26) / 0.18) : 1;
  const activeRingKm =
    ringProgress < 0.25 ? 5 : ringProgress < 0.5 ? 10 : ringProgress < 0.78 ? 20 : 35;

  // Live ETA and distance counters during transit
  const transitFraction =
    phase === 3
      ? clamp01((effectiveProgress - 0.44) / 0.2)
      : phase === 4
        ? clamp01((effectiveProgress - 0.64) / 0.2)
        : phase === 5
          ? clamp01((effectiveProgress - 0.92) / 0.08)
          : 0;

  const remainingKm =
    phase === 3 || phase === 4
      ? Math.max(0.1, Number((scenario.tripKm * (1 - transitFraction)).toFixed(1)))
      : 0;
  const etaMinutes =
    phase === 3 || phase === 4
      ? Math.max(1, Math.round(remainingKm * 2.8))
      : phase === 5 && effectiveProgress < 0.92
        ? 0
        : 0;
  const restMinutes =
    phase === 5 ? Math.min(20, Math.round(clamp01((effectiveProgress - 0.84) / 0.08) * 20)) : 0;

  const showPinHud = effectiveProgress >= 0.62 && effectiveProgress < 0.84;
  const completed = effectiveProgress >= 0.97;

  // Narrator feed messages for all 4 perspectives
  const narrator = useMemo(() => {
    switch (phase) {
      case 0:
        return {
          family: tx(
            `Slip uploaded for ${scenario.bloodGroup}. Your private link is ready.`,
            `${scenario.bloodGroup} রক্তের স্লিপ আপলোড হয়েছে। আপনার ব্যক্তিগত লিংক প্রস্তুত।`,
          ),
          donor: tx(
            "Quiet. No alert is sent until hospital staff review the slip.",
            "এখনো কোনো অ্যালার্ট যায়নি। স্টাফ স্লিপ যাচাই করছেন।",
          ),
          rider: tx(
            `Standing by near ${scenario.riderAreaEn} with spare helmet ready.`,
            `${scenario.riderAreaBn}-এর কাছে অতিরিক্ত হেলমেট নিয়ে প্রস্তুত আছেন।`,
          ),
          desk: tx(
            `New slip waiting at ${scenario.shortEn} blood bank desk.`,
            `${scenario.shortBn} ব্লাড ব্যাংক ডেস্কে নতুন স্লিপ এসেছে।`,
          ),
        };
      case 1:
        return {
          family: tx(
            "Staff approved your request! Searching nearby donors now.",
            "স্টাফ অনুমোদন দিয়েছেন! এখন কাছের ডোনার খোঁজা হচ্ছে।",
          ),
          donor: tx(
            "Checking who rested 90+ days and lives closest to the hospital.",
            "যাঁরা ৯০+ দিন বিশ্রাম নিয়েছেন ও কাছাকাছি থাকেন তাঁদের খোঁজা হচ্ছে।",
          ),
          rider: tx(
            "On alert. Waiting for the first eligible donor to accept.",
            "প্রস্তুত আছেন। প্রথম ডোনার হ্যাঁ বললেই ডাক আসবে।",
          ),
          desk: tx(
            "Human check complete. Protective gate unlocked for donor search.",
            "মানুষের যাচাই সম্পন্ন। এখন ডোনার অ্যালার্ট চালু হয়েছে।",
          ),
        };
      case 2:
        return {
          family: tx(
            `Search rings expanding to ${activeRingKm} km. Live screen updates active.`,
            `খোঁজার বৃত্ত ${activeRingKm} কিমি পর্যন্ত বড় হচ্ছে। লাইভ আপডেট চলছে।`,
          ),
          donor: tx(
            `Trusted circle in ${scenario.donorAreaEn} receives instant phone alert.`,
            `${scenario.donorAreaBn}-এ পরিচিত সার্কেলের ডোনার ফোনে অ্যালার্ট পেয়েছেন।`,
          ),
          rider: tx(
            "Route preview warming up between standby point and hospital.",
            "স্ট্যান্ডবাই পয়েন্ট থেকে হাসপাতালের রাস্তা তৈরি হচ্ছে।",
          ),
          desk: tx(
            "Watching responses live. First eligible donor locks the slot.",
            "সাড়া দেখা হচ্ছে। প্রথম উপযুক্ত ডোনার স্লটটি লক করবেন।",
          ),
        };
      case 3:
        return {
          family: tx(
            "Donor accepted and rider is on the way. Numbers stay private.",
            "ডোনার হ্যাঁ বলেছেন, রাইডার পথে। সবার নম্বর গোপন আছে।",
          ),
          donor: tx(
            `Health check passed. Your 4-digit pickup code is ${scenario.pin}.`,
            `স্বাস্থ্য যাচাই সম্পন্ন। আপনার ৪ সংখ্যার পিকআপ কোড ${scenario.pin}।`,
          ),
          rider: tx(
            `En route to ${scenario.donorAreaEn}. Safety checklist confirmed.`,
            `${scenario.donorAreaBn}-এর পথে রওনা। নিরাপত্তা চেকলিস্ট নিশ্চিত।`,
          ),
          desk: tx(
            `Slot locked for ${scenario.bloodGroup}. Preparing counter handover.`,
            `${scenario.bloodGroup} স্লট নিশ্চিত। কাউন্টার প্রস্তুতি চলছে।`,
          ),
        };
      case 4:
        return {
          family: tx(
            `Picked up safely! Arriving at ${scenario.shortEn} in ~${etaMinutes} min.`,
            `নিরাপদে পিকআপ হয়েছে! প্রায় ${etaMinutes} মিনিটে ${scenario.shortBn}-এ পৌঁছাবেন।`,
          ),
          donor: tx(
            "Code matched inside 300 m circle. Call number now cleared.",
            "৩০০ মিটার বৃত্তে কোড মিলেছে। কল নম্বরটি এখন মুছে গেছে।",
          ),
          rider: tx(
            `Heading to ${scenario.shortEn} counter (${remainingKm} km left).`,
            `${scenario.shortBn} কাউন্টারের দিকে যাচ্ছেন (${remainingKm} কিমি বাকি)।`,
          ),
          desk: tx(
            "Donor incoming. Three simple buttons ready: Donated, Not today, Can't accept.",
            "ডোনার আসছেন। ৩টি সহজ বাটন প্রস্তুত: রক্তদান সম্পন্ন, আজ নয়, গ্রহণ করা যায়নি।",
          ),
        };
      default:
        return {
          family: tx(
            completed
              ? "Done! Thank-you note sent. Your tracking link closes quietly."
              : "Donor is resting safely with juice at the blood bank.",
            completed
              ? "সম্পন্ন! ধন্যবাদ জানানো হয়েছে। ট্র্যাকিং লিংকটি বন্ধ হচ্ছে।"
              : "ডোনার ব্লাড ব্যাংকে জুস নিয়ে নিরাপদে বিশ্রাম নিচ্ছেন।",
          ),
          donor: tx(
            completed
              ? "Safely home! Certificate sent. Next-day check-in scheduled."
              : `20-min rest timer: ${restMinutes}/20 min before the ride home.`,
            completed
              ? "নিরাপদে বাসায়! সনদ পাঠানো হয়েছে। পরদিন খোঁজ নেওয়া হবে।"
              : `বিশ্রামের সময়: ${restMinutes}/২০ মিনিট, এরপর বাসায় ফেরার রাইড।`,
          ),
          rider: tx(
            completed
              ? "Drop-off complete. Marked back on standby."
              : progress >= 0.92
                ? `Returning donor safely back to ${scenario.donorAreaEn}.`
                : "Waiting calmly for the 20-minute rest timer to finish.",
            completed
              ? "বাসায় পৌঁছে দেওয়া সম্পন্ন। আবার স্ট্যান্ডবাই।"
              : progress >= 0.92
                ? `ডোনারকে নিরাপদে ${scenario.donorAreaBn}-এ পৌঁছে দিচ্ছেন।`
                : "২০ মিনিটের বিশ্রাম শেষ হওয়ার অপেক্ষা করছেন।",
          ),
          desk: tx(
            "Outcome recorded with zero disease names stored.",
            "কোনো রোগের নাম ছাড়াই ফলাফল নথিভুক্ত হয়েছে।",
          ),
        };
    }
  }, [phase, scenario, activeRingKm, etaMinutes, remainingKm, restMinutes, completed, progress, tx]);

  return (
    <section
      id="live-map"
      ref={sectionRef}
      className="br-map-section"
      aria-labelledby="br-map-heading"
    >
      <style>{`
        .br-map-section {
          padding: 72px 0;
          background: var(--stone, #f2f4f7);
        }
        .br-map-inner {
          max-width: 1120px;
          margin: 0 auto;
          padding: 0 24px;
        }
        .br-map-head {
          display: flex;
          flex-wrap: wrap;
          align-items: flex-end;
          justify-content: space-between;
          gap: 18px;
          margin-bottom: 24px;
        }
        .br-map-eyebrow {
          font-size: 0.875rem;
          font-weight: 700;
          color: var(--crimson, #be123c);
          margin-bottom: 8px;
        }
        .br-map-title {
          font-family: var(--font-sora), var(--font-bangla), system-ui, sans-serif;
          font-size: clamp(1.6rem, 2.8vw, 2.25rem);
          font-weight: 700;
          line-height: 1.12;
          letter-spacing: -0.025em;
          color: var(--ink, #0a0d12);
          max-width: 620px;
        }
        .br-map-sub {
          margin-top: 10px;
          font-size: 0.96rem;
          color: var(--muted, #525b6c);
          max-width: 580px;
        }

        /* Hospital switcher track (P1) */
        .br-map-track {
          display: inline-flex;
          flex-wrap: wrap;
          gap: 4px;
          padding: 5px;
          border-radius: 999px;
          background: #ffffff;
          max-width: 100%;
        }
        .br-map-hosp-btn {
          appearance: none;
          border: 0;
          min-height: 40px;
          padding: 8px 16px;
          border-radius: 999px;
          background: transparent;
          color: var(--ink-2, #28303f);
          font-family: var(--font-dm), var(--font-bangla), system-ui, sans-serif;
          font-size: 0.875rem;
          font-weight: 700;
          cursor: pointer;
          transition: background-color 0.16s ease, color 0.16s ease;
        }
        .br-map-hosp-btn:hover {
          background: var(--stone, #f2f4f7);
        }
        .br-map-hosp-btn.on {
          background: var(--crimson, #be123c);
          color: #ffffff;
        }
        .br-map-hosp-btn:focus-visible {
          outline: 2px solid var(--crimson, #be123c);
          outline-offset: 2px;
        }

        /* Main split grid */
        .br-map-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.55fr) minmax(0, 0.95fr);
          gap: 20px;
          align-items: start;
        }
        .br-map-canvas-card {
          background: #ffffff;
          border-radius: 20px;
          padding: 16px;
          overflow: hidden;
        }
        .br-map-svg-wrap {
          position: relative;
          border-radius: 14px;
          overflow: hidden;
          background: #eef1f5;
        }
        .br-map-svg {
          width: 100%;
          height: auto;
          display: block;
        }
        .br-map-area-label {
          font-family: var(--font-dm), var(--font-bangla), system-ui, sans-serif;
          font-size: 12px;
          font-weight: 600;
          fill: #647084;
          pointer-events: none;
        }
        .br-map-hosp-label {
          font-family: var(--font-mono), var(--font-bangla), ui-monospace, monospace;
          font-size: 12px;
          font-weight: 700;
          fill: #0a0d12;
          pointer-events: none;
        }

        /* Playback bar */
        .br-map-bar {
          margin-top: 14px;
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
        }
        .br-map-ctrl-group {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }
        .br-map-ctrl {
          appearance: none;
          border: 0;
          min-height: 40px;
          padding: 8px 14px;
          border-radius: 999px;
          background: var(--stone, #f2f4f7);
          color: var(--ink, #0a0d12);
          font-family: var(--font-dm), var(--font-bangla), system-ui, sans-serif;
          font-size: 0.875rem;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 0.16s ease, color 0.16s ease;
        }
        .br-map-ctrl:hover {
          background: var(--ink, #0a0d12);
          color: #ffffff;
        }
        .br-map-ctrl.primary {
          background: var(--ink, #0a0d12);
          color: #ffffff;
        }
        .br-map-ctrl.primary:hover {
          background: var(--dark-2, #1e2636);
        }
        .br-map-telemetry {
          font-family: var(--font-mono), var(--font-bangla), ui-monospace, monospace;
          font-size: 0.8125rem;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
          color: var(--ink, #0a0d12);
          background: var(--stone, #f2f4f7);
          padding: 7px 12px;
          border-radius: 999px;
        }

        /* Clickable phase timeline */
        .br-map-phases {
          margin-top: 12px;
          display: grid;
          grid-template-columns: repeat(6, minmax(0, 1fr));
          gap: 6px;
        }
        .br-map-phase-btn {
          appearance: none;
          border: 0;
          border-radius: 10px;
          padding: 8px 6px;
          background: var(--stone, #f2f4f7);
          color: #344054;
          font-family: var(--font-dm), var(--font-bangla), system-ui, sans-serif;
          font-size: 0.75rem;
          font-weight: 600;
          line-height: 1.25;
          cursor: pointer;
          text-align: center;
          min-height: 44px;
        }
        .br-map-phase-btn.done {
          background: #ecfdf3;
          color: #13793b;
        }
        .br-map-phase-btn.on {
          background: var(--ink, #0a0d12);
          color: #ffffff;
        }

        /* Right narrator panel */
        .br-map-panel {
          background: var(--ink, #0a0d12);
          color: #ffffff;
          border-radius: 20px;
          padding: 22px;
        }
        .br-map-panel-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding-bottom: 14px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.14);
        }
        .br-map-panel-title {
          font-family: var(--font-sora), var(--font-bangla), system-ui, sans-serif;
          font-size: 1.05rem;
          font-weight: 700;
          color: #ffffff;
        }
        .br-map-blood-pill {
          font-family: var(--font-mono), var(--font-bangla), ui-monospace, monospace;
          font-size: 0.875rem;
          font-weight: 700;
          padding: 4px 12px;
          border-radius: 999px;
          background: var(--crimson, #be123c);
          color: #ffffff;
        }
        .br-map-feeds {
          display: flex;
          flex-direction: column;
          gap: 12px;
          margin-top: 16px;
        }
        .br-map-feed-item {
          background: rgba(255, 255, 255, 0.07);
          border-radius: 14px;
          padding: 13px 14px;
        }
        .br-map-feed-role {
          font-size: 0.8125rem;
          font-weight: 700;
          color: #93c5fd;
          margin-bottom: 4px;
          display: flex;
          align-items: center;
          gap: 7px;
        }
        .br-map-feed-role.donor { color: #6ee7b7; }
        .br-map-feed-role.rider { color: #fcd34d; }
        .br-map-feed-role.desk { color: #fda4af; }
        .br-map-feed-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: currentColor;
          flex: none;
        }
        .br-map-feed-text {
          font-size: 0.875rem;
          line-height: 1.48;
          color: #eef1f5;
        }
        .br-map-note {
          margin-top: 14px;
          padding-top: 12px;
          border-top: 1px solid rgba(255, 255, 255, 0.14);
          font-size: 0.8125rem;
          line-height: 1.45;
          color: var(--dark-muted, #b4bdd0);
        }

        /* Animations inside map SVG */
        @keyframes brMapBeacon {
          0% { transform: scale(0.9); opacity: 0.75; }
          100% { transform: scale(2.2); opacity: 0; }
        }
        .br-map-beacon {
          transform-box: fill-box;
          transform-origin: center;
          animation: brMapBeacon 1.6s ease-out infinite;
        }
        @keyframes brMapTrail {
          to { stroke-dashoffset: -24; }
        }
        .br-map-trail {
          stroke-dasharray: 6 6;
          animation: brMapTrail 1.1s linear infinite;
        }

        :lang(bn) .br-map-title {
          line-height: 1.34;
          letter-spacing: 0;
        }
        :lang(bn) .br-map-phase-btn,
        :lang(bn) .br-map-feed-text {
          line-height: 1.45;
        }

        @media (max-width: 959px) {
          .br-map-section {
            padding: 52px 0;
          }
          .br-map-inner {
            padding: 0 16px;
          }
          .br-map-grid {
            grid-template-columns: 1fr;
          }
          .br-map-phases {
            grid-template-columns: repeat(3, minmax(0, 1fr));
          }
          .br-map-hosp-btn,
          .br-map-ctrl {
            min-height: 44px;
          }
        }

        @media (max-width: 560px) {
          .br-map-track {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            width: 100%;
            border-radius: 18px;
          }
          .br-map-hosp-btn {
            border-radius: 14px;
            padding: 8px 12px;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .br-map-beacon,
          .br-map-trail {
            animation: none !important;
          }
        }
      `}</style>

      <div className="br-map-inner">
        <div className="br-map-head">
          <div>
            <div className="br-map-eyebrow">
              {tx("Live Dhaka simulation", "লাইভ ঢাকা সিমুলেশন")}
            </div>
            <h2 id="br-map-heading" className="br-map-title">
              {tx(
                "Watch one blood request travel across Dhaka",
                "ঢাকার ওপর দিয়ে একটি রক্তের অনুরোধ যেভাবে এগিয়ে চলে",
              )}
            </h2>
            <p className="br-map-sub">
              {tx(
                "Pick any of our four hospitals to watch the slip check, widening search rings, rider dispatch, 4-digit pickup handshake, and ride home.",
                "আমাদের ৪টি হাসপাতালের যেকোনোটি বেছে নিন: স্লিপ যাচাই, খোঁজার বৃত্ত, রাইডার পাঠানো, ৪ সংখ্যার কোড মিলানো এবং বাসায় ফেরা লাইভ দেখুন।",
              )}
            </p>
          </div>

          <div
            className="br-map-track"
            role="tablist"
            aria-label={tx("Choose hospital", "হাসপাতাল বেছে নিন")}
          >
            {SCENARIOS.map((s) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={s.id === hospitalId}
                className={`br-map-hosp-btn ${s.id === hospitalId ? "on" : ""}`}
                onClick={() => selectHospital(s.id)}
              >
                {tx(s.shortEn, s.shortBn)}
              </button>
            ))}
          </div>
        </div>

        <div className="br-map-grid">
          {/* Interactive Dhaka SVG map */}
          <div className="br-map-canvas-card">
            <div className="br-map-svg-wrap">
              <svg
                viewBox="0 0 880 500"
                className="br-map-svg"
                role="img"
                aria-label={tx(
                  `Animated Dhaka dispatch map starting at ${scenario.nameEn}`,
                  `${scenario.nameBn} থেকে শুরু হওয়া অ্যানিমেটেড ঢাকা ম্যাপ`,
                )}
              >
                {/* Water bodies: Buriganga bend, Hatirjheel, Gulshan Lake, Balu edge */}
                <path
                  d="M 0 436 Q 170 468 350 456 T 660 478 T 880 460 L 880 500 L 0 500 Z"
                  fill="#dbe4f0"
                />
                <path
                  d="M 326 248 Q 378 238 430 250 T 520 242 Q 536 254 510 264 T 420 266 Q 368 272 326 258 Z"
                  fill="#dbe4f0"
                />
                <path
                  d="M 466 80 Q 478 134 468 188 L 484 190 Q 494 134 480 80 Z"
                  fill="#dbe4f0"
                />
                <path
                  d="M 808 0 Q 828 110 810 230 T 832 450 L 880 450 L 880 0 Z"
                  fill="#dbe4f0"
                  opacity="0.7"
                />

                {/* Minimalist Dhaka major arteries */}
                <g fill="none" stroke="#ffffff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
                  {/* Mirpur Rd */}
                  <path d="M 164 40 L 188 260 L 240 420" />
                  {/* Airport Rd / Kazi Nazrul Islam Ave */}
                  <path d="M 378 26 L 366 150 L 348 250 L 344 338 L 352 432" />
                  {/* Pragati Sarani */}
                  <path d="M 588 30 L 560 176 L 520 310 L 490 436" />
                  {/* Panthapath */}
                  <path d="M 160 296 L 348 286 L 526 286" />
                  {/* Madani Ave to UMCH / Satarkul */}
                  <path d="M 480 130 L 708 110 L 818 114" />
                  {/* Dhanmondi - Shahbagh connector */}
                  <path d="M 192 310 L 346 336" />
                </g>

                {/* Crisp thin road centerlines */}
                <g fill="none" stroke="#d5dbe5" strokeWidth="1.2" strokeLinecap="round">
                  <path d="M 164 40 L 188 260 L 240 420" />
                  <path d="M 378 26 L 366 150 L 348 250 L 344 338 L 352 432" />
                  <path d="M 588 30 L 560 176 L 520 310 L 490 436" />
                  <path d="M 160 296 L 348 286 L 526 286" />
                  <path d="M 480 130 L 708 110 L 818 114" />
                </g>

                {/* Neighborhood labels */}
                {AREA_LABELS.map((area) => {
                  const pt = project(area.lng, area.lat);
                  return (
                    <text
                      key={area.en}
                      x={pt.x}
                      y={pt.y}
                      textAnchor="middle"
                      className="br-map-area-label"
                    >
                      {tx(area.en, area.bn)}
                    </text>
                  );
                })}

                {/* Widening concentric search rings (Phase 2+) */}
                {phase >= 2 && (
                  <g>
                    <circle
                      ref={ringOuterRef}
                      cx={scenario.hospital.x}
                      cy={scenario.hospital.y}
                      r={28 + ringProgress * 220}
                      fill="#be123c"
                      fillOpacity={phase === 2 ? 0.06 : 0.02}
                      stroke="#be123c"
                      strokeOpacity={phase === 2 ? 0.45 : 0.14}
                      strokeWidth="1.8"
                      strokeDasharray="6 6"
                    />
                    <circle
                      ref={ringInnerRef}
                      cx={scenario.hospital.x}
                      cy={scenario.hospital.y}
                      r={20 + ringProgress * 125}
                      fill="none"
                      stroke="#be123c"
                      strokeOpacity={phase === 2 ? 0.55 : 0.16}
                      strokeWidth="1.6"
                    />
                    {phase === 2 && (
                      <g
                        ref={ringLabelGroupRef}
                        transform={`translate(${scenario.hospital.x - 36}, ${scenario.hospital.y - 42 - ringProgress * 92})`}
                      >
                        <rect
                          x="0"
                          y="0"
                          width="72"
                          height="24"
                          rx="12"
                          fill="#0a0d12"
                        />
                        <text
                          ref={ringLabelTextRef}
                          x="36"
                          y="16"
                          textAnchor="middle"
                          fontSize="12"
                          fontWeight="700"
                          fill="#ffffff"
                          fontFamily="var(--font-mono), ui-monospace, monospace"
                        >
                          {activeRingKm} km
                        </text>
                      </g>
                    )}
                  </g>
                )}

                {/* Nearby donor dots */}
                {DONOR_DOTS.map((d, i) => {
                  const lit = phase >= 2 && ringProgress * 4 >= d.ring - 0.5;
                  return (
                    <circle
                      key={i}
                      cx={d.x}
                      cy={d.y}
                      r={lit ? 5.5 : 4}
                      fill={lit ? "#13793b" : "#b8c1d1"}
                      opacity={lit ? 0.92 : 0.55}
                    />
                  );
                })}

                {/* Hidden/subtle spline definitions for rider routing */}
                <path
                  ref={toDonorRef}
                  d={scenario.routeToDonor}
                  fill="none"
                  stroke={phase === 3 ? "#be123c" : "#cfd5e0"}
                  strokeWidth={phase === 3 ? 3.5 : 2}
                  strokeOpacity={phase >= 3 ? 0.85 : 0}
                  className={phase === 3 ? "br-map-trail" : ""}
                />
                <path
                  ref={toHospitalRef}
                  d={scenario.routeToHospital}
                  fill="none"
                  stroke={phase === 4 ? "#13793b" : "#cfd5e0"}
                  strokeWidth={phase === 4 ? 3.8 : 2}
                  strokeOpacity={phase >= 4 ? 0.9 : 0}
                  className={phase === 4 ? "br-map-trail" : ""}
                />
                <path
                  ref={returnRef}
                  d={scenario.routeReturn}
                  fill="none"
                  stroke="#0a0d12"
                  strokeWidth="2.8"
                  strokeOpacity={phase === 5 && progress >= 0.9 ? 0.72 : 0}
                  className={phase === 5 && progress >= 0.9 ? "br-map-trail" : ""}
                />

                {/* 300m pickup circle around donor */}
                {phase >= 3 && phase < 5 && (
                  <circle
                    cx={scenario.donor.x}
                    cy={scenario.donor.y}
                    r="24"
                    fill="#13793b"
                    fillOpacity="0.12"
                    stroke="#13793b"
                    strokeWidth="1.6"
                    strokeDasharray="4 4"
                  />
                )}

                {/* Chosen winning donor dot */}
                {phase >= 2 && (
                  <g>
                    {phase === 2 && (
                      <circle
                        cx={scenario.donor.x}
                        cy={scenario.donor.y}
                        r="10"
                        fill="#13793b"
                        className="br-map-beacon"
                      />
                    )}
                    <circle cx={scenario.donor.x} cy={scenario.donor.y} r="9" fill="#13793b" stroke="#ffffff" strokeWidth="2.5" />
                  </g>
                )}

                {/* All 4 BloodRide hospitals */}
                {SCENARIOS.map((h) => {
                  const isActive = h.id === scenario.id;
                  const beaconColor = phase === 0 ? "#b45309" : phase === 1 ? "#13793b" : "#be123c";
                  return (
                    <g key={h.id} onClick={() => selectHospital(h.id)} style={{ cursor: "pointer" }}>
                      {isActive && (
                        <circle
                          cx={h.hospital.x}
                          cy={h.hospital.y}
                          r="14"
                          fill={beaconColor}
                          className="br-map-beacon"
                        />
                      )}
                      {isActive && phase >= 1 && (
                        <circle
                          cx={h.hospital.x}
                          cy={h.hospital.y}
                          r="20"
                          fill="none"
                          stroke="#13793b"
                          strokeWidth="2"
                          opacity="0.7"
                        />
                      )}
                      <circle
                        cx={h.hospital.x}
                        cy={h.hospital.y}
                        r={isActive ? 12 : 7.5}
                        fill={isActive ? beaconColor : "#0a0d12"}
                        stroke="#ffffff"
                        strokeWidth={isActive ? 3 : 2}
                      />
                      {isActive && (
                        <path
                          d={`M ${h.hospital.x} ${h.hospital.y - 5} V ${h.hospital.y + 5} M ${h.hospital.x - 5} ${h.hospital.y} H ${h.hospital.x + 5}`}
                          stroke="#ffffff"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                        />
                      )}
                      <rect
                        x={h.hospital.x - 32}
                        y={h.hospital.y + (isActive ? 16 : 12)}
                        width="64"
                        height="20"
                        rx="10"
                        fill="#ffffff"
                        opacity="0.95"
                      />
                      <text
                        x={h.hospital.x}
                        y={h.hospital.y + (isActive ? 30 : 26)}
                        textAnchor="middle"
                        className="br-map-hosp-label"
                      >
                        {h.shortEn}
                      </text>
                    </g>
                  );
                })}

                {/* Rider motorbike puck */}
                {phase >= 3 && (
                  <g
                    ref={puckRef}
                    transform={`translate(${scenario.riderStart.x}, ${scenario.riderStart.y})`}
                  >
                    <circle r="13" fill="#0a0d12" stroke="#ffffff" strokeWidth="2.5" />
                    <circle r="4.5" fill="#be123c" />
                  </g>
                )}

                {/* Floating PIN Verified HUD pill */}
                {showPinHud && (
                  <g
                    transform={`translate(${Math.min(680, Math.max(20, scenario.donor.x - 86))}, ${Math.max(24, scenario.donor.y - 58)})`}
                  >
                    <rect width="174" height="32" rx="16" fill="#0a0d12" />
                    <circle cx="18" cy="16" r="6" fill="#13793b" />
                    <text
                      x="32"
                      y="20"
                      fontSize="12"
                      fontWeight="700"
                      fill="#ffffff"
                      fontFamily="var(--font-mono), ui-monospace, monospace"
                    >
                      {`PIN ${scenario.pin} · ${tx("Verified", "যাচাইকৃত")}`}
                    </text>
                  </g>
                )}

                {/* Completed certificate HUD pill */}
                {completed && (
                  <g transform="translate(290, 24)">
                    <rect width="300" height="36" rx="18" fill="#13793b" />
                    <text
                      x="150"
                      y="22"
                      textAnchor="middle"
                      fontSize="13"
                      fontWeight="700"
                      fill="#ffffff"
                      fontFamily="var(--font-dm), var(--font-bangla), system-ui, sans-serif"
                    >
                      {tx("Completed · Certificate sent", "সম্পন্ন · সনদ পাঠানো হয়েছে")}
                    </text>
                  </g>
                )}
              </svg>
            </div>

            {/* Playback controls */}
            <div className="br-map-bar">
              <div className="br-map-ctrl-group">
                <button
                  type="button"
                  className="br-map-ctrl primary"
                  onClick={() => setPlaying((v) => !v)}
                >
                  {effectivePlaying ? tx("Pause", "থামান") : tx("Play", "চালান")}
                </button>
                <button
                  type="button"
                  className="br-map-ctrl"
                  onClick={() => {
                    setProgress(0);
                    setPlaying(true);
                  }}
                >
                  {tx("Replay", "আবার দেখুন")}
                </button>
                <button
                  type="button"
                  className="br-map-ctrl"
                  onClick={() => setSpeed((s) => (s === 1 ? 2 : 1))}
                >
                  {speed}x
                </button>
              </div>

              <div className="br-map-telemetry">
                {phase === 3 || phase === 4
                  ? `${remainingKm} km · ${etaMinutes} min`
                  : phase === 5 && progress < 0.92
                    ? tx(`Rest ${restMinutes}/20m`, `বিশ্রাম ${restMinutes}/২০মি`)
                    : tx(`${scenario.shortEn} · ${scenario.areaEn}`, `${scenario.shortBn} · ${scenario.areaBn}`)}
              </div>
            </div>

            {/* Clickable 6-phase timeline */}
            <div className="br-map-phases" role="group" aria-label={tx("Simulation phases", "সিমুলেশনের ধাপ")}>
              {PHASE_BOUNDS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`br-map-phase-btn ${phase === p.id ? "on" : phase > p.id ? "done" : ""}`}
                  onClick={() => jumpPhase(p.id)}
                >
                  {tx(p.labelEn, p.labelBn)}
                </button>
              ))}
            </div>
          </div>

          {/* Right narrator feed */}
          <aside className="br-map-panel" aria-live="polite">
            <div className="br-map-panel-top">
              <div>
                <div className="br-map-panel-title">
                  {tx("What everyone sees right now", "এই মুহূর্তে সবাই যা দেখছেন")}
                </div>
              </div>
              <span className="br-map-blood-pill">{scenario.bloodGroup}</span>
            </div>

            <div className="br-map-feeds">
              <div className="br-map-feed-item">
                <div className="br-map-feed-role">
                  <span className="br-map-feed-dot" />
                  {tx("Family's phone", "পরিবারের ফোন")}
                </div>
                <p className="br-map-feed-text">{narrator.family}</p>
              </div>

              <div className="br-map-feed-item">
                <div className="br-map-feed-role donor">
                  <span className="br-map-feed-dot" />
                  {tx("Donor's phone", "ডোনারের ফোন")}
                </div>
                <p className="br-map-feed-text">{narrator.donor}</p>
              </div>

              <div className="br-map-feed-item">
                <div className="br-map-feed-role rider">
                  <span className="br-map-feed-dot" />
                  {tx("Rider's phone", "রাইডারের ফোন")}
                </div>
                <p className="br-map-feed-text">{narrator.rider}</p>
              </div>

              <div className="br-map-feed-item">
                <div className="br-map-feed-role desk">
                  <span className="br-map-feed-dot" />
                  {tx("Blood bank desk", "ব্লাড ব্যাংক ডেস্ক")}
                </div>
                <p className="br-map-feed-text">{narrator.desk}</p>
              </div>
            </div>

            <p className="br-map-note">
              {tx(
                "Illustrative replay using real Dhaka hospital positions. No real donor data is shown.",
                "ঢাকার আসল হাসপাতালের অবস্থান দিয়ে তৈরি ডেমো। এখানে কোনো আসল ডোনারের তথ্য নেই।",
              )}
            </p>
          </aside>
        </div>
      </div>
    </section>
  );
}
