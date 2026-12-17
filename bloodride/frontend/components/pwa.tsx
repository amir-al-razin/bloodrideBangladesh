"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useLang } from "@/lib/i18n";

function subscribeOnline(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

// Registers the service worker so /donor can be installed as a home-screen PWA.
export default function Pwa() {
  const { tx } = useLang();
  const [installable, setInstallable] = useState(false);
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallable(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  if (!installable && online) return null;
  return (
    <div className="container noprint" style={{ paddingBottom: 20 }}>
      {!online && (
        <p className="small banner ochre" style={{ marginTop: 12 }} role="status">
          {tx(
            "You are offline. Saved pages stay readable, but new alerts and messages wait for a connection.",
            "আপনি এখন অফলাইনে আছেন। সংরক্ষিত পৃষ্ঠা দেখা যাবে, নতুন অ্যালার্ট ও বার্তার জন্য ইন্টারনেট প্রয়োজন।",
          )}
        </p>
      )}
      {installable && (
        <p className="small banner" style={{ marginTop: 12 }}>
          {tx(
            "Add BloodRide BD to your home screen from your browser menu so urgent donor alerts open directly.",
            "ব্রাউজার মেনু থেকে BloodRide BD হোম স্ক্রিনে যোগ করুন, যাতে জরুরি ডোনার অ্যালার্ট সোজা খুলে যায়।",
          )}
        </p>
      )}
    </div>
  );
}
