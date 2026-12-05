"use client";

import { useEffect, useState } from "react";

// Registers the service worker, so /donor can be added to a home screen and opened without a
// browser bar. Also shows the one-line "add to home screen" hint a donor needs.
export default function Pwa() {
  const [installable, setInstallable] = useState(false);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const onPrompt = (e: Event) => { e.preventDefault(); setInstallable(true); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  if (!installable) return null;
  return (
    <p className="small notice" style={{ marginTop: 12 }}>
      Add BloodRide to your home screen from your browser menu, so an alert can take over the screen.
    </p>
  );
}
