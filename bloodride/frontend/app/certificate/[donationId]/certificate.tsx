"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiError, get, getMe, post } from "@/lib/api";
import { monthName, useLang, errorText } from "@/lib/i18n";
import LoadingCards from "@/components/loading";

// The certificate and the attendance letter, on one printable A4 page.
// The 90-day date is not printed here: it is the donor's own page and nobody else's business.

type Cert = {
  donation_id: number;
  donated_on: string;
  hospital: string;
  hospital_address: string;
  check_in_feeling: string;
  checked_in_at: string | null;
};

export default function Certificate() {
  const { donationId } = useParams<{ donationId: string }>();
  const router = useRouter();
  const { lang, tx } = useLang();
  const [c, setC] = useState<Cert | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  // The signed-in donor owns this certificate, so the printed letter can say whose it is.
  const [donorName, setDonorName] = useState("");
  useEffect(() => {
    getMe().then((m) => setDonorName(m?.full_name ?? "")).catch(() => {});
  }, []);

  useEffect(() => {
    get<Cert>(`/api/me/certificates/${donationId}`)
      .then(setC)
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) router.replace(`/donor?next=/certificate/${donationId}`);
        else setError(errorText(e, lang));
      });
  }, [donationId, router, lang]);

  async function checkIn(feeling: "fine" | "unwell") {
    try {
      await post(`/api/me/check-in/${donationId}`, { feeling });
      setNote(
        feeling === "fine"
          ? tx("Thank you. Nothing else needed.", "ধন্যবাদ। আর কিছু লাগবে না।")
          : tx("Thank you. Our team will call you today.", "ধন্যবাদ। আমাদের টিম আজ আপনাকে ফোন করবে।"),
      );
      setC(await get<Cert>(`/api/me/certificates/${donationId}`));
    } catch (e) {
      setError(errorText(e, lang));
    }
  }

  if (error) {
    return (
      <>
        <h1>{tx("Certificate", "সনদ")}</h1>
        <p className="error">{error}</p>
        <Link className="btn" href="/donor">{tx("Back to my page", "আমার পেজে ফিরুন")}</Link>
      </>
    );
  }
  if (!c) return <LoadingCards rows={2} />;

  const donatedOn = new Date(c.donated_on);
  const date = `${donatedOn.getDate()} ${monthName(donatedOn, lang, true)} ${donatedOn.getFullYear()}`;

  return (
    <>
      <h1 style={{ marginBottom: 6 }}>{tx("Certificate of donation", "রক্তদানের সনদ")}</h1>
      <div className="row" style={{ gap: 10 }}>
        <span className="pill-badge crimson tabular">{tx("Donation", "রক্তদান")} #{c.donation_id}</span>
        <span className="lead" style={{ marginTop: 0 }}>
          {tx(`For ${date} at ${c.hospital}.`, `${date} তারিখে ${c.hospital}-এ।`)}
        </span>
      </div>

      <section className="card stack" style={{ marginTop: 22 }}>
        <p style={{ fontSize: "1rem", lineHeight: 1.6 }}>
          {tx("This is to record that a voluntary blood donation was made at ", "এই সনদটি এই মর্মে যে স্বেচ্ছায় রক্তদান করা হয়েছে ")}
          <b>{c.hospital}</b>
          {c.hospital_address ? `, ${c.hospital_address}` : ""}
          {tx(" on ", "-এ ")}<b>{date}</b>{tx("", " তারিখে")}
          {tx(
            ", accompanied by BloodRide BD, who provide the transport and escort at no cost to the donor.",
            ", BloodRide BD-এর যাতায়াত ও রাইডারসহায়তা নিয়ে, যার জন্য ডোনারকে কোনো খরচ দিতে হয় না।",
          )}
        </p>
        <p className="small">
          {tx(
            "BloodRide BD never charges a donor, and never pays for blood. The family pays for the trip.",
            "BloodRide BD ডোনারের কাছ থেকে কখনো টাকা নেয় না, রক্তের বিনিময়ে টাকাও দেয় না। ট্রিপের খরচ পরিবার দেয়।",
          )}
        </p>
      </section>

      <section className="card stack" style={{ marginTop: 16 }}>
        <h2>{tx("Attendance letter", "উপস্থিতিপত্র")}</h2>
        <p>
          {tx(
            "Travelling to and from this donation took part of a working day. Please treat the absence as a medical appointment: it was a voluntary donation, arranged and escorted by BloodRide BD.",
            "এই রক্তদানে আসা-যাওয়ায় কর্মদিবসের কিছুটা সময় লেগেছে। অনুপস্থিতিটিকে চিকিৎসার অ্যাপয়েন্টমেন্ট হিসাবে গণ্য করুন: এটি ছিল স্বেচ্ছায় রক্তদান, যা BloodRide BD আয়োজন করে রাইডারসহ সম্পন্ন করেছে।",
          )}
        </p>
        {donorName && <p><b>{tx("Donor", "রক্তদাতা")}: {donorName}</b></p>}
        <p className="small tabular">{date} - {c.hospital} - {tx("donation", "রক্তদান")} #{c.donation_id}</p>
      </section>

      <section className="card stack no-print" style={{ marginTop: 16 }}>
        <h2>{tx("How are you feeling today?", "আজ কেমন আছেন?")}</h2>
        {c.check_in_feeling !== "unknown" ? (
          <div className="row">
            <span className={`pill-badge ${c.check_in_feeling === "fine" ? "emerald" : "crimson"}`}>
              {tx("Answered", "উত্তর")}: {c.check_in_feeling === "fine" ? tx("fine", "ভালো") : tx("unwell", "শরীর খারাপ")}
            </span>
            <span className="small">{tx("You can answer again if that has changed.", "অবস্থা বদলালে আবার উত্তর দিতে পারেন।")}</span>
          </div>
        ) : (
          <p className="small">
            {tx(
              "One tap. An “unwell” answer reaches our Ops team, and nobody else.",
              "এক ট্যাপ। “শরীর খারাপ” উত্তর শুধু আমাদের অপস টিমের কাছেই পৌঁছায়, আর কারও না।",
            )}
          </p>
        )}
        <div className="row">
          <button type="button" className="btn" onClick={() => checkIn("fine")}>{tx("I am fine", "ভালো আছি")}</button>
          <button type="button" className="btn ghost" onClick={() => checkIn("unwell")}>{tx("I do not feel well", "শরীর খারাপ লাগছে")}</button>
        </div>
        {note && <p className="notice ok">{note}</p>}
      </section>

      <div className="row no-print" style={{ marginTop: 20 }}>
        <button type="button" className="btn red" onClick={() => window.print()}>{tx("Print both", "দুটোই প্রিন্ট করুন")}</button>
        <Link className="btn ghost" href="/donor">{tx("Back to my page", "আমার পেজে ফিরুন")}</Link>
      </div>
    </>
  );
}
