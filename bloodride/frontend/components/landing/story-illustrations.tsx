"use client";

import React from "react";
import { useLang } from "@/lib/i18n";

export type StoryIllustrationProps = {
  step: number;
  active?: boolean;
  className?: string;
  hideStyles?: boolean;
};

/**
 * Shared scoped CSS for all 8 editorial SVG illustrations.
 * Pure Tonal Sora palette, crisp architectural shapes, zero glows,
 * and strict prefers-reduced-motion support.
 */
function IllustrationStyles() {
  return (
    <style>{`
      .br-ill-wrap {
        width: 100%;
        display: block;
      }
      .br-ill-svg {
        width: 100%;
        height: auto;
        display: block;
        border-radius: 16px;
        background: #f2f4f7;
      }
      .br-ill-label {
        font-family: var(--font-dm), var(--font-bangla), system-ui, sans-serif;
        font-weight: 600;
      }
      .br-ill-mono {
        font-family: var(--font-mono), var(--font-bangla), ui-monospace, monospace;
        font-variant-numeric: tabular-nums;
      }

      /* 1. Slip scanline + pop-in check */
      @keyframes brIllScan {
        0%, 100% { transform: translateY(0px); opacity: 0.9; }
        50% { transform: translateY(108px); opacity: 1; }
      }
      @keyframes brIllPop {
        0%, 100% { transform: scale(1); opacity: 1; }
        50% { transform: scale(1.018); opacity: 1; }
      }
      .br-ill-scan {
        animation: brIllScan 3.2s cubic-bezier(0.45, 0, 0.55, 1) infinite;
      }
      .br-ill-pop {
        transform-box: fill-box;
        transform-origin: center;
        animation: brIllPop 3.2s cubic-bezier(0.16, 1, 0.3, 1) infinite;
      }

      /* 2. Verification shield pulse */
      @keyframes brIllShield {
        0%, 100% { transform: translateY(0px); }
        50% { transform: translateY(-4px); }
      }
      @keyframes brIllDash {
        to { stroke-dashoffset: -28; }
      }
      .br-ill-shield {
        animation: brIllShield 3.4s ease-in-out infinite;
      }
      .br-ill-dash {
        stroke-dasharray: 6 8;
        animation: brIllDash 1.8s linear infinite;
      }

      /* 3. Expanding radar rings */
      @keyframes brIllRing {
        0% { transform: scale(0.45); opacity: 0.85; }
        80% { opacity: 0.22; }
        100% { transform: scale(1.18); opacity: 0; }
      }
      @keyframes brIllNode {
        0%, 100% { opacity: 0.4; transform: scale(0.92); }
        50% { opacity: 1; transform: scale(1.14); }
      }
      .br-ill-ring {
        transform-box: fill-box;
        transform-origin: center;
        animation: brIllRing 3.6s ease-out infinite;
      }
      .br-ill-ring-2 { animation-delay: 0.9s; }
      .br-ill-ring-3 { animation-delay: 1.8s; }
      .br-ill-node {
        transform-box: fill-box;
        transform-origin: center;
        animation: brIllNode 2.6s ease-in-out infinite;
      }
      .br-ill-node-2 { animation-delay: 0.5s; }
      .br-ill-node-3 { animation-delay: 1.0s; }
      .br-ill-node-4 { animation-delay: 1.5s; }

      /* 4. Health check tick sequencing */
      @keyframes brIllTick1 {
        0%, 12% { opacity: 0.25; }
        24%, 92% { opacity: 1; }
        100% { opacity: 0.25; }
      }
      @keyframes brIllTick2 {
        0%, 32% { opacity: 0.25; }
        46%, 92% { opacity: 1; }
        100% { opacity: 0.25; }
      }
      @keyframes brIllBadge {
        0%, 48% { opacity: 0.35; transform: translateY(4px); }
        64%, 92% { opacity: 1; transform: translateY(0px); }
        100% { opacity: 0.35; transform: translateY(4px); }
      }
      .br-ill-tick-1 { animation: brIllTick1 3.8s ease-out infinite; }
      .br-ill-tick-2 { animation: brIllTick2 3.8s ease-out infinite; }
      .br-ill-badge { animation: brIllBadge 3.8s cubic-bezier(0.16, 1, 0.3, 1) infinite; }

      /* 5. Rider travel slide */
      @keyframes brIllRider {
        0% { transform: translate(0px, 0px); }
        50% { transform: translate(92px, -32px); }
        100% { transform: translate(168px, -10px); }
      }
      .br-ill-rider {
        animation: brIllRider 3.8s cubic-bezier(0.45, 0, 0.55, 1) infinite alternate;
      }

      /* 6. Geofence pulse & lock shackle */
      @keyframes brIllLockOpen {
        0%, 40% { transform: translateY(0px); }
        60%, 92% { transform: translateY(-7px); }
        100% { transform: translateY(0px); }
      }
      @keyframes brIllFence {
        0%, 100% { transform: scale(0.96); opacity: 0.55; }
        50% { transform: scale(1.03); opacity: 0.9; }
      }
      .br-ill-lock-shackle {
        animation: brIllLockOpen 3.4s cubic-bezier(0.16, 1, 0.3, 1) infinite;
      }
      .br-ill-fence {
        transform-box: fill-box;
        transform-origin: center;
        animation: brIllFence 3.2s ease-in-out infinite;
      }

      /* 7. Rest arc countdown fill */
      @keyframes brIllArc {
        0% { stroke-dashoffset: 188; }
        75%, 100% { stroke-dashoffset: 24; }
      }
      .br-ill-arc {
        stroke-dasharray: 188;
        animation: brIllArc 4s cubic-bezier(0.16, 1, 0.3, 1) infinite;
      }

      /* 8. Certificate float & heart pulse */
      @keyframes brIllCert {
        0%, 100% { transform: translateY(0px); }
        50% { transform: translateY(-5px); }
      }
      @keyframes brIllHeart {
        0%, 100% { transform: scale(1); }
        18% { transform: scale(1.16); }
        34% { transform: scale(1); }
        48% { transform: scale(1.12); }
        64% { transform: scale(1); }
      }
      .br-ill-cert {
        animation: brIllCert 4s ease-in-out infinite;
      }
      .br-ill-heart {
        transform-box: fill-box;
        transform-origin: center;
        animation: brIllHeart 2.8s ease-in-out infinite;
      }

      @media (prefers-reduced-motion: reduce) {
        .br-ill-scan,
        .br-ill-pop,
        .br-ill-shield,
        .br-ill-dash,
        .br-ill-ring,
        .br-ill-node,
        .br-ill-tick-1,
        .br-ill-tick-2,
        .br-ill-badge,
        .br-ill-rider,
        .br-ill-lock-shackle,
        .br-ill-fence,
        .br-ill-arc,
        .br-ill-cert,
        .br-ill-heart {
          animation: none !important;
        }
      }
    `}</style>
  );
}

/** 1. Slip Photo Snap */
export function SlipSnapIllustration({ className }: { className?: string }) {
  const { tx } = useLang();
  return (
    <svg
      viewBox="0 0 420 300"
      className={`br-ill-svg ${className ?? ""}`}
      role="img"
      aria-label={tx(
        "Phone camera scanning a doctor's blood slip and creating a private tracking link",
        "ফোনের ক্যামেরায় ডাক্তারের স্লিপ স্ক্যান করে ব্যক্তিগত ট্র্যাকিং লিংক তৈরি হচ্ছে",
      )}
    >
      {/* Subtle tonal background plates */}
      <rect x="28" y="34" width="364" height="232" rx="22" fill="#e6e9ef" />
      <circle cx="86" cy="96" r="46" fill="#dce1ea" />
      <circle cx="338" cy="210" r="38" fill="#dce1ea" />

      {/* Phone frame */}
      <rect x="116" y="28" width="152" height="244" rx="24" fill="#0a0d12" />
      <rect x="125" y="42" width="134" height="216" rx="16" fill="#ffffff" />
      {/* Camera pill */}
      <rect x="172" y="34" width="40" height="5" rx="2.5" fill="#28303f" />

      {/* Doctor's requisition slip inside viewfinder */}
      <rect x="142" y="66" width="100" height="132" rx="10" fill="#f2f4f7" />
      <rect x="154" y="80" width="52" height="8" rx="4" fill="#be123c" />
      <rect x="154" y="96" width="76" height="6" rx="3" fill="#cfd5e0" />
      <rect x="154" y="109" width="64" height="6" rx="3" fill="#cfd5e0" />
      <rect x="154" y="122" width="72" height="6" rx="3" fill="#cfd5e0" />
      <rect x="154" y="142" width="36" height="20" rx="6" fill="#ffe4e8" />
      <text x="172" y="156" textAnchor="middle" fontSize="12" fontWeight="700" fill="#be123c" className="br-ill-mono">
        O+
      </text>
      <rect x="198" y="142" width="32" height="20" rx="6" fill="#e6e9ef" />
      <text x="214" y="156" textAnchor="middle" fontSize="12" fontWeight="700" fill="#0a0d12" className="br-ill-mono">
        2u
      </text>
      <rect x="154" y="172" width="76" height="14" rx="4" fill="#dce1ea" />

      {/* Viewfinder corners */}
      <path d="M137 78 V62 H153" fill="none" stroke="#0a0d12" strokeWidth="3" strokeLinecap="round" />
      <path d="M231 62 H247 V78" fill="none" stroke="#0a0d12" strokeWidth="3" strokeLinecap="round" />
      <path d="M137 186 V202 H153" fill="none" stroke="#0a0d12" strokeWidth="3" strokeLinecap="round" />
      <path d="M231 202 H247 V186" fill="none" stroke="#0a0d12" strokeWidth="3" strokeLinecap="round" />

      {/* Animated scanline beam */}
      <g className="br-ill-scan">
        <rect x="136" y="72" width="112" height="3" rx="1.5" fill="#be123c" />
        <rect x="136" y="75" width="112" height="12" fill="#be123c" opacity="0.14" />
      </g>

      {/* Camera shutter button */}
      <circle cx="192" cy="230" r="14" fill="#0a0d12" />
      <circle cx="192" cy="230" r="9" fill="#ffffff" />

      {/* Floating private link bubble (solid obsidian, generous padding, zero clip) */}
      <g className="br-ill-pop">
        <rect x="234" y="148" width="174" height="72" rx="16" fill="#0a0d12" />
        <circle cx="258" cy="184" r="14" fill="#13793b" />
        <path d="M252 184.5 L256.2 188.5 L264.5 179.5" fill="none" stroke="#ffffff" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        <text x="282" y="177" fontSize="12" fontWeight="700" fill="#ffffff" className="br-ill-label">
          {tx("Private link", "ব্যক্তিগত লিংক")}
        </text>
        <text x="282" y="196" fontSize="12" fontWeight="500" fill="#b4bdd0" className="br-ill-label">
          {tx("Locked for you", "শুধু আপনার জন্য")}
        </text>
      </g>

      {/* Small crimson badge top left */}
      <rect x="44" y="66" width="84" height="32" rx="16" fill="#ffffff" />
      <circle cx="62" cy="82" r="5" fill="#be123c" />
      <text x="74" y="86" fontSize="12" fontWeight="700" fill="#0a0d12" className="br-ill-label">
        {tx("Snap", "ছবি")}
      </text>
    </svg>
  );
}

/** 2. Hospital Verification Gate */
export function VerificationGateIllustration({ className }: { className?: string }) {
  const { tx } = useLang();
  return (
    <svg
      viewBox="0 0 420 300"
      className={`br-ill-svg ${className ?? ""}`}
      role="img"
      aria-label={tx(
        "Hospital blood bank desk reviewing a slip before releasing stock or starting donor alerts",
        "হাসপাতালের ব্লাড ব্যাংক স্টাফ স্লিপ যাচাই করে স্টক অথবা ডোনার অ্যালার্ট চালু করছেন",
      )}
    >
      <rect x="24" y="28" width="372" height="244" rx="22" fill="#e6e9ef" />

      {/* Incoming slip card */}
      <rect x="44" y="76" width="84" height="106" rx="12" fill="#ffffff" />
      <rect x="56" y="92" width="44" height="7" rx="3.5" fill="#be123c" />
      <rect x="56" y="106" width="60" height="5" rx="2.5" fill="#d2d7e0" />
      <rect x="56" y="118" width="50" height="5" rx="2.5" fill="#d2d7e0" />
      <rect x="56" y="138" width="60" height="28" rx="8" fill="#f2f4f7" />
      <text x="86" y="156" textAnchor="middle" fontSize="12" fontWeight="700" fill="#0a0d12" className="br-ill-label">
        {tx("Slip", "স্লিপ")}
      </text>

      {/* Connector to gate */}
      <line x1="128" y1="129" x2="162" y2="129" stroke="#0a0d12" strokeWidth="2.5" className="br-ill-dash" />

      {/* Central human gate shield */}
      <g className="br-ill-shield">
        <path
          d="M210 56 L256 76 V130 C256 164 236 190 210 202 C184 190 164 164 164 130 V76 Z"
          fill="#0a0d12"
        />
        <path
          d="M210 72 L242 86 V128 C242 154 227 174 210 184 C193 174 178 154 178 128 V86 Z"
          fill="#1e2636"
        />
        <circle cx="210" cy="112" r="14" fill="#ffffff" />
        <path d="M192 150 C192 138 200 132 210 132 C220 132 228 138 228 150" fill="#ffffff" />
        <circle cx="232" cy="158" r="13" fill="#13793b" />
        <path d="M226.5 158.5 L230.2 162 L237.5 154" fill="none" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      </g>

      {/* Blocked unverified slip pill */}
      <rect x="44" y="206" width="128" height="40" rx="12" fill="#ffe4e8" />
      <circle cx="64" cy="226" r="9" fill="#be123c" />
      <path d="M60.5 222.5 L67.5 229.5 M67.5 222.5 L60.5 229.5" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
      <text x="80" y="230" fontSize="12" fontWeight="700" fill="#9f1239" className="br-ill-label">
        {tx("Unverified", "যাচাইহীন")}
      </text>

      {/* Choice fork arrows */}
      <path d="M256 112 C276 112 276 86 296 86" fill="none" stroke="#13793b" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M256 146 C276 146 276 184 296 184" fill="none" stroke="#be123c" strokeWidth="2.8" strokeLinecap="round" />

      {/* Fork A: Shelf Stock */}
      <rect x="296" y="58" width="84" height="58" rx="14" fill="#dcfce7" />
      <text x="338" y="83" textAnchor="middle" fontSize="12" fontWeight="700" fill="#13793b" className="br-ill-label">
        {tx("Stock unit", "স্টক ইউনিট")}
      </text>
      <text x="338" y="101" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0f5132" className="br-ill-label">
        {tx("Ready now", "এখনই প্রস্তুত")}
      </text>

      {/* Fork B: Live Donor Search */}
      <rect x="296" y="156" width="84" height="58" rx="14" fill="#ffffff" />
      <text x="338" y="181" textAnchor="middle" fontSize="12" fontWeight="700" fill="#be123c" className="br-ill-label">
        {tx("Donor alert", "ডোনার অ্যালার্ট")}
      </text>
      <text x="338" y="199" textAnchor="middle" fontSize="12" fontWeight="600" fill="#525b6c" className="br-ill-label">
        {tx("Approved", "অনুমোদিত")}
      </text>
    </svg>
  );
}

/** 3. Widening Dhaka Search Rings */
export function SearchRingsIllustration({ className }: { className?: string }) {
  const { tx } = useLang();
  return (
    <svg
      viewBox="0 0 420 300"
      className={`br-ill-svg ${className ?? ""}`}
      role="img"
      aria-label={tx(
        "Search rings expanding across Dhaka from 5 km to 35 km lighting up nearby donors",
        "ঢাকার ওপর ৫ থেকে ৩৫ কিমি পর্যন্ত বৃত্ত বড় হয়ে কাছের ডোনারদের খুঁজে বের করছে",
      )}
    >
      {/* Minimal city blocks */}
      <rect x="24" y="24" width="372" height="252" rx="22" fill="#e6e9ef" />
      <g fill="#dbe0e9">
        <rect x="44" y="42" width="58" height="40" rx="8" />
        <rect x="116" y="42" width="76" height="32" rx="8" />
        <rect x="252" y="44" width="66" height="48" rx="8" />
        <rect x="332" y="44" width="44" height="72" rx="8" />
        <rect x="42" y="196" width="72" height="54" rx="8" />
        <rect x="288" y="192" width="84" height="60" rx="8" />
        <rect x="148" y="218" width="94" height="38" rx="8" />
      </g>

      {/* Static widening search rings */}
      <circle cx="210" cy="148" r="118" fill="none" stroke="#cfd5e0" strokeWidth="1.5" strokeDasharray="5 5" />
      <circle cx="210" cy="148" r="88" fill="none" stroke="#b8c1d1" strokeWidth="1.5" strokeDasharray="5 5" />
      <circle cx="210" cy="148" r="58" fill="#be123c" fillOpacity="0.06" stroke="#be123c" strokeWidth="1.6" strokeOpacity="0.45" />
      <circle cx="210" cy="148" r="30" fill="#be123c" fillOpacity="0.1" stroke="#be123c" strokeWidth="1.8" />

      {/* Animated radar sweeps */}
      <circle cx="210" cy="148" r="108" fill="none" stroke="#be123c" strokeWidth="2" className="br-ill-ring" />
      <circle cx="210" cy="148" r="108" fill="none" stroke="#be123c" strokeWidth="1.6" className="br-ill-ring br-ill-ring-2" />
      <circle cx="210" cy="148" r="108" fill="none" stroke="#be123c" strokeWidth="1.2" className="br-ill-ring br-ill-ring-3" />

      {/* Distance labels */}
      <text x="210" y="114" textAnchor="middle" fontSize="12" fontWeight="700" fill="#9f1239" className="br-ill-mono">
        5 km
      </text>
      <text x="268" y="96" fontSize="12" fontWeight="600" fill="#525b6c" className="br-ill-mono">
        10 km
      </text>
      <text x="298" y="70" fontSize="12" fontWeight="600" fill="#525b6c" className="br-ill-mono">
        20 km
      </text>
      <text x="328" y="246" fontSize="12" fontWeight="600" fill="#525b6c" className="br-ill-mono">
        35 km
      </text>

      {/* Trusted circle donor dots (emerald) */}
      <circle cx="182" cy="134" r="7" fill="#13793b" className="br-ill-node" />
      <circle cx="236" cy="166" r="7" fill="#13793b" className="br-ill-node br-ill-node-2" />
      {/* Nearby donor dots (ink) */}
      <circle cx="152" cy="108" r="6" fill="#0a0d12" className="br-ill-node br-ill-node-3" />
      <circle cx="286" cy="128" r="6" fill="#0a0d12" className="br-ill-node br-ill-node-4" />
      <circle cx="144" cy="192" r="6" fill="#0a0d12" className="br-ill-node br-ill-node-2" />
      <circle cx="268" cy="212" r="6" fill="#0a0d12" className="br-ill-node br-ill-node-3" />

      {/* Center hospital marker */}
      <circle cx="210" cy="148" r="14" fill="#be123c" />
      <path d="M210 141 V155 M203 148 H217" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" />

      {/* Compact legend pill */}
      <rect x="38" y="232" width="176" height="32" rx="16" fill="#0a0d12" />
      <circle cx="56" cy="248" r="5" fill="#13793b" />
      <text x="68" y="252" fontSize="12" fontWeight="600" fill="#ffffff" className="br-ill-label">
        {tx("Trusted circles first", "আগে পরিচিত সার্কেল")}
      </text>
    </svg>
  );
}

/** 4. Donor One-Tap Yes & Health Check */
export function DonorAcceptIllustration({ className }: { className?: string }) {
  const { tx } = useLang();
  return (
    <svg
      viewBox="0 0 420 300"
      className={`br-ill-svg ${className ?? ""}`}
      role="img"
      aria-label={tx(
        "Donor answering two quick health ticks and locking the donation slot with one tap",
        "ডোনার দুটি স্বাস্থ্য প্রশ্নের উত্তর দিয়ে এক ট্যাপে রক্তদানের স্লট নিশ্চিত করছেন",
      )}
    >
      <rect x="24" y="28" width="372" height="244" rx="22" fill="#e6e9ef" />

      {/* Donor phone */}
      <rect x="112" y="26" width="196" height="248" rx="26" fill="#0a0d12" />
      <rect x="122" y="40" width="176" height="220" rx="18" fill="#ffffff" />

      {/* Alert header */}
      <rect x="136" y="54" width="148" height="44" rx="12" fill="#ffe4e8" />
      <rect x="146" y="64" width="30" height="24" rx="7" fill="#be123c" />
      <text x="161" y="80" textAnchor="middle" fontSize="12" fontWeight="700" fill="#ffffff" className="br-ill-mono">
        O+
      </text>
      <text x="184" y="74" fontSize="12" fontWeight="700" fill="#0a0d12" className="br-ill-label">
        {tx("Nearby request", "কাছের অনুরোধ")}
      </text>
      <text x="184" y="90" fontSize="12" fontWeight="500" fill="#525b6c" className="br-ill-mono">
        2.4 km
      </text>

      {/* Health tick 1 */}
      <g className="br-ill-tick-1">
        <rect x="136" y="110" width="148" height="32" rx="10" fill="#f2f4f7" />
        <circle cx="154" cy="126" r="9" fill="#13793b" />
        <path d="M150 126 L153 129 L158.5 123" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <text x="170" y="130" fontSize="12" fontWeight="600" fill="#0a0d12" className="br-ill-label">
          {tx("Rested 90+ days", "৯০+ দিন বিশ্রাম")}
        </text>
      </g>

      {/* Health tick 2 */}
      <g className="br-ill-tick-2">
        <rect x="136" y="149" width="148" height="32" rx="10" fill="#f2f4f7" />
        <circle cx="154" cy="165" r="9" fill="#13793b" />
        <path d="M150 165 L153 168 L158.5 162" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <text x="170" y="169" fontSize="12" fontWeight="600" fill="#0a0d12" className="br-ill-label">
          {tx("Feeling well today", "আজ সুস্থ আছেন")}
        </text>
      </g>

      {/* One-tap yes button */}
      <rect x="136" y="196" width="148" height="44" rx="22" fill="#0a0d12" />
      <text x="210" y="223" textAnchor="middle" fontSize="13" fontWeight="700" fill="#ffffff" className="br-ill-label">
        {tx("I can donate", "আমি রক্ত দেব")}
      </text>

      {/* Floating eligibility badge */}
      <g className="br-ill-badge">
        <rect x="248" y="88" width="142" height="42" rx="21" fill="#13793b" />
        <circle cx="270" cy="109" r="10" fill="#ffffff" />
        <path d="M266 109 L269 112 L274.5 106" fill="none" stroke="#13793b" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <text x="286" y="113" fontSize="12" fontWeight="700" fill="#ffffff" className="br-ill-label">
          {tx("Slot locked", "স্লট নিশ্চিত")}
        </text>
      </g>
    </svg>
  );
}

/** 5. Vetted Rider Dispatch */
export function RiderDispatchIllustration({ className }: { className?: string }) {
  const { tx } = useLang();
  return (
    <svg
      viewBox="0 0 420 300"
      className={`br-ill-svg ${className ?? ""}`}
      role="img"
      aria-label={tx(
        "Vetted motorbike rider carrying a spare helmet riding along a curved Dhaka road to pick up the donor",
        "যাচাইকৃত রাইডার অতিরিক্ত হেলমেট নিয়ে ডোনারকে আনতে রওনা হয়েছেন",
      )}
    >
      <rect x="24" y="28" width="372" height="244" rx="22" fill="#e6e9ef" />

      {/* Minimal background buildings */}
      <rect x="44" y="54" width="46" height="90" rx="8" fill="#dbe0e9" />
      <rect x="100" y="74" width="38" height="70" rx="8" fill="#dbe0e9" />
      <rect x="280" y="50" width="52" height="78" rx="8" fill="#dbe0e9" />
      <rect x="342" y="68" width="34" height="60" rx="8" fill="#dbe0e9" />

      {/* Curved road */}
      <path d="M52 214 Q170 120 264 166 T364 148" fill="none" stroke="#cfd5e0" strokeWidth="28" strokeLinecap="round" />
      <path d="M52 214 Q170 120 264 166 T364 148" fill="none" stroke="#ffffff" strokeWidth="2.8" strokeLinecap="round" className="br-ill-dash" />

      {/* Donor waiting pin */}
      <circle cx="352" cy="144" r="18" fill="#13793b" fillOpacity="0.18" />
      <circle cx="352" cy="144" r="10" fill="#13793b" />
      <text x="348" y="182" textAnchor="middle" fontSize="12" fontWeight="700" fill="#0a0d12" className="br-ill-label">
        {tx("Donor", "ডোনার")}
      </text>

      {/* Animated motorbike rider silhouette */}
      <g className="br-ill-rider">
        <g transform="translate(88, 178)">
          {/* Shadow */}
          <ellipse cx="26" cy="24" rx="26" ry="5" fill="#0a0d12" opacity="0.14" />
          {/* Wheels */}
          <circle cx="8" cy="16" r="9" fill="none" stroke="#0a0d12" strokeWidth="4" />
          <circle cx="44" cy="16" r="9" fill="none" stroke="#0a0d12" strokeWidth="4" />
          {/* Bike frame */}
          <path d="M8 16 L22 4 L38 6 L44 16 M18 16 L34 16" fill="none" stroke="#be123c" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          {/* Rider torso & helmet */}
          <path d="M22 4 L18 -10 L28 -12" fill="none" stroke="#0a0d12" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="22" cy="-20" r="8" fill="#0a0d12" />
          <rect x="24" y="-23" width="6" height="4" rx="2" fill="#ffffff" />
        </g>
      </g>

      {/* Safety checklist card */}
      <rect x="44" y="42" width="174" height="72" rx="14" fill="#0a0d12" />
      <circle cx="66" cy="66" r="8" fill="#13793b" />
      <path d="M62.5 66 L65 68.5 L69.5 63.5" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
      <text x="82" y="70" fontSize="12" fontWeight="600" fill="#ffffff" className="br-ill-label">
        {tx("Spare helmet ready", "অতিরিক্ত হেলমেট")}
      </text>
      <circle cx="66" cy="92" r="8" fill="#13793b" />
      <path d="M62.5 92 L65 94.5 L69.5 89.5" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
      <text x="82" y="96" fontSize="12" fontWeight="600" fill="#ffffff" className="br-ill-label">
        {tx("Phone charged", "ফোনে চার্জ আছে")}
      </text>
    </svg>
  );
}

/** 6. 4-Digit Geofenced Handshake */
export function PinHandshakeIllustration({ className }: { className?: string }) {
  const { tx } = useLang();
  return (
    <svg
      viewBox="0 0 420 300"
      className={`br-ill-svg ${className ?? ""}`}
      role="img"
      aria-label={tx(
        "Donor and rider matching a 4-digit pickup code inside a 300 meter safety circle",
        "৩০০ মিটার বৃত্তের ভেতর ডোনার ও রাইডার ৪ সংখ্যার কোড মিলিয়ে পিকআপ নিশ্চিত করছেন",
      )}
    >
      <rect x="24" y="28" width="372" height="244" rx="22" fill="#e6e9ef" />

      {/* 300m geofence ring */}
      <circle cx="210" cy="154" r="108" fill="#13793b" fillOpacity="0.07" stroke="#13793b" strokeWidth="2" strokeDasharray="6 6" className="br-ill-fence" />
      <rect x="172" y="34" width="76" height="24" rx="12" fill="#ffffff" />
      <text x="210" y="50" textAnchor="middle" fontSize="12" fontWeight="700" fill="#13793b" className="br-ill-mono">
        300 m
      </text>

      {/* Left phone: Donor */}
      <rect x="58" y="84" width="114" height="156" rx="18" fill="#0a0d12" />
      <rect x="66" y="96" width="98" height="132" rx="12" fill="#ffffff" />
      <text x="115" y="122" textAnchor="middle" fontSize="12" fontWeight="600" fill="#525b6c" className="br-ill-label">
        {tx("Donor", "ডোনার")}
      </text>
      <rect x="76" y="138" width="78" height="42" rx="10" fill="#0a0d12" />
      <text x="115" y="165" textAnchor="middle" fontSize="18" fontWeight="700" fill="#ffffff" className="br-ill-mono" letterSpacing="3">
        4829
      </text>
      <text x="115" y="204" textAnchor="middle" fontSize="12" fontWeight="600" fill="#525b6c" className="br-ill-label">
        {tx("Share code", "কোড দিন")}
      </text>

      {/* Right phone: Rider */}
      <rect x="248" y="84" width="114" height="156" rx="18" fill="#0a0d12" />
      <rect x="256" y="96" width="98" height="132" rx="12" fill="#ffffff" />
      <text x="305" y="122" textAnchor="middle" fontSize="12" fontWeight="600" fill="#525b6c" className="br-ill-label">
        {tx("Rider", "রাইডার")}
      </text>
      <g className="br-ill-mono" fontSize="15" fontWeight="700" textAnchor="middle">
        <rect x="266" y="138" width="18" height="32" rx="5" fill="#f2f4f7" />
        <text x="275" y="159" fill="#0a0d12">4</text>
        <rect x="287" y="138" width="18" height="32" rx="5" fill="#f2f4f7" />
        <text x="296" y="159" fill="#0a0d12">8</text>
        <rect x="308" y="138" width="18" height="32" rx="5" fill="#f2f4f7" />
        <text x="317" y="159" fill="#0a0d12">2</text>
        <rect x="329" y="138" width="18" height="32" rx="5" fill="#dcfce7" />
        <text x="338" y="159" fill="#13793b">9</text>
      </g>
      <rect x="266" y="186" width="78" height="28" rx="14" fill="#13793b" />
      <text x="305" y="204" textAnchor="middle" fontSize="12" fontWeight="700" fill="#ffffff" className="br-ill-label">
        {tx("Picked up", "পিকআপ")}
      </text>

      {/* Animated padlock center */}
      <circle cx="210" cy="158" r="24" fill="#ffffff" />
      <g transform="translate(198, 146)">
        <path
          d="M6 12 V8 A6 6 0 0 1 18 8 V12"
          fill="none"
          stroke="#13793b"
          strokeWidth="3"
          strokeLinecap="round"
          className="br-ill-lock-shackle"
        />
        <rect x="2" y="11" width="20" height="15" rx="4" fill="#13793b" />
        <circle cx="12" cy="18.5" r="2.2" fill="#ffffff" />
      </g>
    </svg>
  );
}

/** 7. Counter Handover & 20-Min Rest */
export function CounterRestIllustration({ className }: { className?: string }) {
  const { tx } = useLang();
  return (
    <svg
      viewBox="0 0 420 300"
      className={`br-ill-svg ${className ?? ""}`}
      role="img"
      aria-label={tx(
        "Hospital counter with three simple verdict buttons and a 20 minute rest timer",
        "হাসপাতালের কাউন্টারে ৩টি সহজ বাটন ও ২০ মিনিটের বিশ্রাম টাইমার",
      )}
    >
      <rect x="24" y="28" width="372" height="244" rx="22" fill="#e6e9ef" />

      {/* Left card: 3-button verdict panel (no disease names ever) */}
      <rect x="44" y="54" width="194" height="162" rx="18" fill="#ffffff" />
      <text x="62" y="80" fontSize="12" fontWeight="700" fill="#525b6c" className="br-ill-label">
        {tx("Blood bank desk", "ব্লাড ব্যাংক ডেস্ক")}
      </text>

      <rect x="60" y="96" width="162" height="32" rx="10" fill="#13793b" />
      <text x="141" y="116" textAnchor="middle" fontSize="12" fontWeight="700" fill="#ffffff" className="br-ill-label">
        {tx("Donated", "রক্তদান সম্পন্ন")}
      </text>

      <rect x="60" y="136" width="162" height="32" rx="10" fill="#f2f4f7" />
      <text x="141" y="156" textAnchor="middle" fontSize="12" fontWeight="700" fill="#0a0d12" className="br-ill-label">
        {tx("Not today", "আজ নয়")}
      </text>

      <rect x="60" y="176" width="162" height="28" rx="10" fill="#ffe4e8" />
      <text x="141" y="194" textAnchor="middle" fontSize="12" fontWeight="700" fill="#be123c" className="br-ill-label">
        {tx("Can't accept", "গ্রহণ করা যায়নি")}
      </text>

      {/* Right card: 20-minute rest arc */}
      <rect x="256" y="54" width="120" height="162" rx="18" fill="#0a0d12" />
      <text x="316" y="80" textAnchor="middle" fontSize="12" fontWeight="600" fill="#b4bdd0" className="br-ill-label">
        {tx("Rest timer", "বিশ্রাম")}
      </text>
      <circle cx="316" cy="136" r="30" fill="none" stroke="#28303f" strokeWidth="8" />
      <circle
        cx="316"
        cy="136"
        r="30"
        fill="none"
        stroke="#13793b"
        strokeWidth="8"
        strokeLinecap="round"
        transform="rotate(-90 316 136)"
        className="br-ill-arc"
      />
      <text x="316" y="142" textAnchor="middle" fontSize="16" fontWeight="700" fill="#ffffff" className="br-ill-mono">
        20m
      </text>
      <text x="316" y="194" textAnchor="middle" fontSize="12" fontWeight="600" fill="#b4bdd0" className="br-ill-label">
        {tx("Juice & sit", "জুস ও বিশ্রাম")}
      </text>

      {/* Bottom reassurance pill */}
      <rect x="44" y="228" width="332" height="32" rx="16" fill="#dcfce7" />
      <text x="210" y="248" textAnchor="middle" fontSize="12" fontWeight="700" fill="#0f5132" className="br-ill-label">
        {tx("Even if \"Not today\", the ride home is included.", "\"আজ নয়\" হলেও বাসায় ফেরার রাইড থাকছে।")}
      </text>
    </svg>
  );
}

/** 8. Ride Home, Certificate & Next-Day Care */
export function RideHomeCertIllustration({ className }: { className?: string }) {
  const { tx } = useLang();
  return (
    <svg
      viewBox="0 0 420 300"
      className={`br-ill-svg ${className ?? ""}`}
      role="img"
      aria-label={tx(
        "Return ride home, donation certificate, and next-day wellness check-in",
        "বাসায় ফেরা, রক্তদানের সনদ এবং পরদিন কেমন আছেন খোঁজ নেওয়া",
      )}
    >
      <rect x="24" y="28" width="372" height="244" rx="22" fill="#e6e9ef" />

      {/* Return path arc */}
      <path d="M72 224 Q190 264 334 214" fill="none" stroke="#0a0d12" strokeWidth="2.4" strokeLinecap="round" className="br-ill-dash" />
      <circle cx="72" cy="224" r="9" fill="#be123c" />
      <path d="M72 219 V229 M67 224 H77" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="334" cy="214" r="10" fill="#13793b" />
      <path d="M329 214 L334 209 L339 214 V219 H329 Z" fill="#ffffff" />

      {/* Donation certificate card */}
      <g className="br-ill-cert">
        <rect x="64" y="54" width="212" height="142" rx="16" fill="#ffffff" />
        <rect x="80" y="70" width="60" height="8" rx="4" fill="#be123c" />
        <rect x="80" y="88" width="136" height="12" rx="5" fill="#0a0d12" />
        <rect x="80" y="110" width="166" height="6" rx="3" fill="#d2d7e0" />
        <rect x="80" y="124" width="140" height="6" rx="3" fill="#d2d7e0" />
        <rect x="80" y="150" width="96" height="28" rx="14" fill="#f2f4f7" />
        <text x="128" y="168" textAnchor="middle" fontSize="12" fontWeight="700" fill="#0a0d12" className="br-ill-label">
          {tx("Certificate", "রক্তদানের সনদ")}
        </text>
        <circle cx="240" cy="162" r="16" fill="#dcfce7" />
        <path d="M233 162 L238 167 L247 157" fill="none" stroke="#13793b" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      </g>

      {/* Next-day check-in card */}
      <rect x="242" y="102" width="136" height="84" rx="16" fill="#0a0d12" />
      <g className="br-ill-heart" transform="translate(268, 126)">
        <path
          d="M0 4 C0 -2 8 -4 10 2 C12 -4 20 -2 20 4 C20 11 10 17 10 17 C10 17 0 11 0 4 Z"
          fill="#be123c"
        />
      </g>
      <text x="300" y="138" fontSize="12" fontWeight="700" fill="#ffffff" className="br-ill-label">
        {tx("Next day", "পরদিন")}
      </text>
      <text x="260" y="166" fontSize="12" fontWeight="500" fill="#b4bdd0" className="br-ill-label">
        {tx("Feeling well?", "কেমন আছেন?")}
      </text>
    </svg>
  );
}

export function StoryIllustrationStyles() {
  return <IllustrationStyles />;
}

/**
 * Dispatcher component selecting one of the 8 bespoke illustrations by 1-based step index.
 */
export function StoryIllustration({ step, className, hideStyles = false }: StoryIllustrationProps) {
  return (
    <div className="br-ill-wrap">
      {!hideStyles && <IllustrationStyles />}
      {step === 1 && <SlipSnapIllustration className={className} />}
      {step === 2 && <VerificationGateIllustration className={className} />}
      {step === 3 && <SearchRingsIllustration className={className} />}
      {step === 4 && <DonorAcceptIllustration className={className} />}
      {step === 5 && <RiderDispatchIllustration className={className} />}
      {step === 6 && <PinHandshakeIllustration className={className} />}
      {step === 7 && <CounterRestIllustration className={className} />}
      {step === 8 && <RideHomeCertIllustration className={className} />}
    </div>
  );
}
