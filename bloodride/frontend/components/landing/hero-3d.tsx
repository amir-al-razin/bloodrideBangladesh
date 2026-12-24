"use client";

export type Hero3DProps = {
  className?: string;
};

/**
 * Full-bleed minimalist architectural Dhaka map with a crimson blood trace artery,
 * restrained ECG heartbeat pulse, and geometric hospital beacon.
 * Pure inline SVG + CSS animation: zero WebGL, zero JS rAF, zero raster assets, zero cartoons.
 */
export function Hero3D({ className = "" }: Hero3DProps) {
  return (
    <div
      className={`br-hero-bleed ${className}`.trim()}
      aria-hidden="true"
    >
      <svg
        className="br-hero-bleed-svg"
        viewBox="0 0 1000 760"
        fill="none"
        preserveAspectRatio="xMaxYMin slice"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <filter
            id="br-hosp-shadow"
            x="-35%"
            y="-35%"
            width="170%"
            height="170%"
          >
            <feDropShadow
              dx="0"
              dy="12"
              stdDeviation="18"
              floodColor="#0a0d12"
              floodOpacity="0.09"
            />
            <feDropShadow
              dx="0"
              dy="2"
              stdDeviation="4"
              floodColor="#0a0d12"
              floodOpacity="0.04"
            />
          </filter>
        </defs>

        {/* Sweeping pale cool-blue-gray water ribbon (Hatirjheel / Buriganga inspiration) */}
        <path
          d="M 160 760 C 260 660, 410 610, 560 565 C 715 518, 865 445, 1020 355"
          stroke="#edf2f7"
          strokeWidth="58"
          strokeLinecap="round"
        />
        <path
          d="M 650 -30 C 710 65, 795 110, 885 118 C 940 123, 985 116, 1025 102"
          stroke="#edf2f7"
          strokeWidth="28"
          strokeLinecap="round"
        />

        {/* Subtle architectural Dhaka street grid lines */}
        <g stroke="#e9edf3" strokeWidth="1" strokeLinecap="round">
          {/* Major N-S arteries */}
          <path d="M 330 -20 L 290 780" />
          <path d="M 455 -20 L 430 290 L 395 780" />
          <path d="M 595 -20 L 580 340 L 545 780" />
          <path d="M 760 -20 L 760 780" />
          <path d="M 895 -20 L 920 380 L 875 780" />

          {/* Cross E-W avenues */}
          <path d="M 120 95 L 1020 75" />
          <path d="M 120 210 L 1020 210" />
          <path d="M 120 335 L 1020 315" />
          <path d="M 120 465 L 1020 445" />
          <path d="M 120 595 L 1020 575" />

          {/* Subtle Dhaka diagonal connectors */}
          <path d="M 225 460 L 495 185 L 690 -20" />
          <path d="M 445 555 L 745 225 L 980 -20" />
          <path d="M 590 325 L 995 510" />
          <path d="M 250 220 L 660 400" />
          <path d="M 655 595 L 995 270" />
          <path d="M 370 110 L 840 165" />
        </g>

        {/* Faint dashed distance rings centered quietly on the hospital beacon */}
        <g
          fill="none"
          stroke="#e5e9f0"
          strokeWidth="1.2"
          strokeDasharray="4 7"
        >
          <circle cx="760" cy="210" r="96" />
          <circle cx="760" cy="210" r="190" />
          <circle cx="760" cy="210" r="300" />
          <circle cx="760" cy="210" r="425" />
        </g>

        {/* Very subtle concentric solid inner ring around hospital */}
        <circle
          cx="760"
          cy="210"
          r="52"
          fill="#c8102e"
          fillOpacity="0.035"
          stroke="#c8102e"
          strokeOpacity="0.14"
          strokeWidth="1"
        />

        {/* Secondary faint feeder traces converging into the main blood artery */}
        <path
          d="M 1015 565 C 880 520, 745 455, 652 340"
          stroke="rgba(200, 16, 46, 0.22)"
          strokeWidth="1.4"
          strokeDasharray="4 6"
          strokeLinecap="round"
        />
        <path
          d="M 505 765 C 515 620, 565 495, 648 344"
          stroke="rgba(200, 16, 46, 0.2)"
          strokeWidth="1.4"
          strokeDasharray="4 6"
          strokeLinecap="round"
        />

        {/* Subtle vellum halo under main blood trace */}
        <path
          d="M 275 515 C 335 450, 395 405, 488 405 L 510 405 L 520 392 L 530 417 L 543 356 L 556 430 L 567 397 L 579 405 C 635 405, 695 315, 760 210"
          stroke="#c8102e"
          strokeOpacity="0.07"
          strokeWidth="9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Primary Blood Trace Artery with restrained ECG heartbeat pulse dip */}
        <path
          d="M 275 515 C 335 450, 395 405, 488 405 L 510 405 L 520 392 L 530 417 L 543 356 L 556 430 L 567 397 L 579 405 C 635 405, 695 315, 760 210"
          stroke="#c8102e"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Whisper-slow travelling pulse along the main trace (pure CSS) */}
        <path
          className="br-hero-trace-pulse"
          d="M 275 515 C 335 450, 395 405, 488 405 L 510 405 L 520 392 L 530 417 L 543 356 L 556 430 L 567 397 L 579 405 C 635 405, 695 315, 760 210"
          stroke="#ff8da1"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Subtle waypoint nodes along feeder lines */}
        <circle cx="835" cy="488" r="3.5" fill="#c8102e" fillOpacity="0.32" />
        <circle cx="536" cy="596" r="3.5" fill="#c8102e" fillOpacity="0.28" />

        {/* Minimalist Donor Node (start of trace - pure concentric dot) */}
        <g>
          <circle cx="275" cy="515" r="15" fill="#c8102e" fillOpacity="0.1" />
          <circle cx="275" cy="515" r="8.5" fill="#ffffff" />
          <circle cx="275" cy="515" r="5" fill="#c8102e" />
        </g>

        {/* Minimalist Hospital Destination Beacon (upper-right focal point, zero text) */}
        <g transform="translate(730, 180)">
          <rect
            x="0"
            y="0"
            width="60"
            height="60"
            rx="18"
            fill="#ffffff"
            filter="url(#br-hosp-shadow)"
          />
          <rect
            x="26.5"
            y="16"
            width="7"
            height="28"
            rx="3.5"
            fill="#c8102e"
          />
          <rect
            x="16"
            y="26.5"
            width="28"
            height="7"
            rx="3.5"
            fill="#c8102e"
          />
          {/* Subtle emerald verified dot */}
          <circle
            cx="54"
            cy="6"
            r="6.5"
            fill="#13793b"
            stroke="#ffffff"
            strokeWidth="2.5"
          />
        </g>
      </svg>

      {/* Soft pure white feather masks so left copy & bottom stats sit on pristine white */}
      <div className="br-hero-bleed-fade-left" />
      <div className="br-hero-bleed-fade-bottom" />
    </div>
  );
}

export default Hero3D;
