"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { get, type Hospital, type PublicConfig } from "@/lib/api";
import { errorText, useLang } from "@/lib/i18n";

// Printable A4 hospital ward QR poster. Scanning opens /request with hospital pre-selected.
export default function Poster() {
  const { hospitalId } = useParams<{ hospitalId: string }>();
  const { lang, tx } = useLang();
  const [hospital, setHospital] = useState<Hospital | null>(null);
  const [qr, setQr] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    get<PublicConfig>("/api/public-config")
      .catch(() => ({ public_base_url: "" }))
      .then((cfg) => {
        const base = (cfg?.public_base_url || window.location.origin).replace(/\/+$/, "");
        const link = `${base}/request?hospital=${hospitalId}`;
        if (!alive) return;
        setUrl(link);
        QRCode.toDataURL(link, { width: 640, margin: 1, errorCorrectionLevel: "M" })
          .then((img) => {
            if (alive) setQr(img);
          })
          .catch(() => {});
      });
    get<Hospital>(`/api/hospitals/${hospitalId}`)
      .then((h) => {
        if (alive) setHospital(h);
      })
      .catch((e) => {
        if (alive) setError(errorText(e, lang));
      });
    return () => {
      alive = false;
    };
  }, [hospitalId, lang]);

  if (error) {
    return (
      <main className="container narrow">
        <p className="error" role="alert">{error}</p>
        <Link href="/posters" className="btn ghost sm" style={{ marginTop: 16 }}>{tx("Back to all posters", "সব পোস্টারে ফিরুন")}</Link>
      </main>
    );
  }

  const isUmch = hospital ? /united medical|umch/i.test(hospital.name) : false;
  const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(url);

  return (
    <main className="container poster">
      <h1>
        {tx("Need blood?", "রক্ত লাগবে?")}
        <br />
        {tx("Scan here.", "এখানে স্ক্যান করুন।")}
      </h1>

      <div className="row" style={{ justifyContent: "center", marginTop: 12 }}>
        <span style={{ fontFamily: "var(--font-sora), sans-serif", fontWeight: 700, fontSize: "1rem", letterSpacing: "-0.02em" }}>
          <span className="red">Blood</span>Ride BD
        </span>
        {isUmch && <span className="pill-badge crimson">{tx("UMCH Pilot", "UMCH পাইলট")}</span>}
      </div>

      <p className="lead" style={{ margin: "12px auto 0", fontWeight: 600, color: "var(--ink)" }}>
        {hospital ? hospital.name : tx("Loading hospital...", "হাসপাতাল লোড হচ্ছে...")}
      </p>
      {hospital?.address ? (
        <p className="small" style={{ marginTop: 4 }}>{hospital.address}</p>
      ) : null}

      <div className="qr">
        {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
        {qr ? <img src={qr} alt={tx(`QR code for ${url}`, `\u2066${url}\u2069-এর QR কোড`)} /> : <p className="muted">{tx("Generating QR code...", "QR কোড তৈরি হচ্ছে...")}</p>}
      </div>
      {isLocalhost && (
        <p className="notice warn noprint" role="alert" style={{ maxWidth: "52ch", margin: "12px auto 0" }}>
          {tx(
            "Warning: this QR link points to localhost/127.0.0.1 and will not open from a phone. Set PUBLIC_BASE_URL before printing.",
            "সতর্কতা: এই QR লিংকটি localhost/127.0.0.1-এ নির্দেশ করছে এবং ফোন থেকে খুলবে না। প্রিন্ট করার আগে PUBLIC_BASE_URL সেট করুন।",
          )}
        </p>
      )}

      <p style={{ fontSize: "1.05rem", fontWeight: 600, maxWidth: "46ch", margin: "0 auto" }}>
        {tx(
          "Upload the doctor's slip. The blood bank checks shelf stock or approves live matching for nearby donors.",
          "ডাক্তারের স্লিপ আপলোড করুন। ব্লাড ব্যাংক শেলফ স্টক দেখবে, অথবা কাছের ডোনারদের সঙ্গে সরাসরি মিলিয়ে দেওয়ার অনুমোদন দেবে।",
        )}
      </p>
      <p className="lead" style={{ margin: "10px auto 0", color: "var(--ink-2)" }} lang="bn">
        রক্ত লাগবে? স্ক্যান করুন।
      </p>
      <p className="small tabular" style={{ marginTop: 18 }}>
        {tx("No account needed - Blood is always free", "অ্যাকাউন্ট লাগবে না - রক্ত সবসময় বিনামূল্যে")} - {url}
      </p>

      <div className="row noprint" style={{ justifyContent: "center", marginTop: 24 }}>
        <button type="button" className="btn red" onClick={() => window.print()}>
          {tx("Print A4 poster", "A4 পোস্টার প্রিন্ট")}
        </button>
        <Link href="/posters" className="btn ghost">
          {tx("All hospitals", "সব হাসপাতাল")}
        </Link>
      </div>
    </main>
  );
}
