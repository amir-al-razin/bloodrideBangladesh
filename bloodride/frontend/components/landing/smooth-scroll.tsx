"use client";

import { useEffect, useRef } from "react";

export type SmoothScrollProps = {
  children: React.ReactNode;
};

/**
 * Lightweight scroll progress crimson hairline pinned below the sticky header.
 * Uses a passive scroll listener throttled with requestAnimationFrame and direct
 * GPU transform updates so scrolling never triggers React re-renders.
 */
export function ScrollProgressRail() {
  const fillRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = fillRef.current;
    if (!el || typeof window === "undefined") return;

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mq.matches) return;

    let rafId = 0;

    const update = () => {
      rafId = 0;
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = docHeight > 0 ? Math.max(0, Math.min(1, window.scrollY / docHeight)) : 0;
      el.style.transform = `scaleX(${ratio.toFixed(4)})`;
    };

    const schedule = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });

    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div className="br-scroll-rail" aria-hidden="true">
      <div
        ref={fillRef}
        className="br-scroll-rail-fill"
        style={{ transform: "scaleX(0)" }}
      />
    </div>
  );
}

/**
 * Uses native browser compositor scrolling (no JS scroll hijacking).
 * Programmatic anchor jumps use scrollIntoView({ behavior: "smooth" }) directly.
 */
export function SmoothScroll({ children }: SmoothScrollProps) {
  return <>{children}</>;
}

export default SmoothScroll;
