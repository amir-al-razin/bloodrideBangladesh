"use client";

import { useLang } from "@/lib/i18n";

/**
 * The first paint of every data screen, before its data arrives.
 *
 * It exists because the only loading state used to be one line of text, so each page shifted by
 * CLS 0.46 to 0.68 when the real cards landed (audit 10C P1-4). The blocks below are roughly the
 * height of what replaces them, and the whole thing is announced once through `role="status"` with
 * a visually hidden label, so a screen reader hears "লোড হচ্ছে" instead of silence.
 */
export default function LoadingCards({
  rows = 3,
  label,
  minHeight = 360,
}: {
  rows?: number;
  label?: { en: string; bn: string };
  minHeight?: number;
}) {
  const { tx } = useLang();
  return (
    <div className="stack" role="status" aria-live="polite" style={{ marginTop: 24, minHeight }}>
      <span className="sr-only">{label ? tx(label.en, label.bn) : tx("Loading", "লোড হচ্ছে")}</span>
      <div className="skeleton" style={{ height: 140 }} aria-hidden="true" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton" style={{ height: 84 }} aria-hidden="true" />
      ))}
    </div>
  );
}
