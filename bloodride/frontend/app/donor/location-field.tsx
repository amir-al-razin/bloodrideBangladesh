"use client";

import { useState } from "react";
import { AREAS, areaLabel } from "@/lib/areas";
import { useLang } from "@/lib/i18n";

export type Spot = { lat: number; lng: number; label: string };

/** Home area for the distance search: the browser's location, or a Dhaka area from the list. */
export default function LocationField({ value, onChange }: { value: Spot | null; onChange: (s: Spot) => void }) {
  const { lang, tx } = useLang();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function useMine() {
    if (!navigator.geolocation) {
      return setError(tx("This browser can’t share location. Choose your area instead.", "এই ব্রাউজার লোকেশন শেয়ার করতে পারে না। এলাকা বেছে নিন।"));
    }
    setBusy(true);
    setError("");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        // rounded to about 100 m: enough for the search, kinder to privacy
        const lat = Math.round(p.coords.latitude * 1000) / 1000;
        const lng = Math.round(p.coords.longitude * 1000) / 1000;
        onChange({ lat, lng, label: tx("My current location", "আমার বর্তমান লোকেশন") });
        setBusy(false);
      },
      () => { setError(tx("Location not shared. Choose your area instead.", "লোকেশন শেয়ার হয়নি। এলাকা বেছে নিন।")); setBusy(false); },
      { enableHighAccuracy: false, timeout: 10_000 },
    );
  }

  return (
    <div className="field">
      <span>{tx("Where you usually are", "আপনি সাধারণত কোথায় থাকেন")}</span>
      <div className="row" style={{ alignItems: "stretch" }}>
        <select className="input" style={{ flex: "1 1 220px" }}
                value={AREAS.some((a) => a.name === value?.label) ? value?.label : ""}
                onChange={(e) => {
                  const a = AREAS.find((x) => x.name === e.target.value);
                  if (a) onChange({ lat: a.lat, lng: a.lng, label: a.name });
                }}>
          <option value="">{value && !AREAS.some((a) => a.name === value.label) ? value.label : tx("Choose your area", "আপনার এলাকা বেছে নিন")}</option>
          {AREAS.map((a) => <option key={a.name} value={a.name}>{areaLabel(a.name, lang)}</option>)}
        </select>
        <button type="button" className="btn ghost" onClick={useMine} disabled={busy}>{busy ? tx("Finding...", "খোঁজা হচ্ছে...") : tx("Use my location", "আমার লোকেশন ব্যবহার করুন")}</button>
      </div>
      <span className="hint">{tx("Home, hall or campus. Only the distance is ever shown to anyone, never your location.", "বাসা, হল বা ক্যাম্পাস। কাউকে শুধু দূরত্বই দেখানো হয়, আপনার লোকেশন কখনো নয়।")}</span>
      {error && <span className="hint" style={{ color: "var(--red)" }}>{error}</span>}
    </div>
  );
}
