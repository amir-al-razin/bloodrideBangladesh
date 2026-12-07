"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiError, get, post } from "@/lib/api";

// The certificate and the attendance letter (phase 1, slice 5), on one printable page.
// The 90-day date is not printed here: it is the donor's own page and nobody else's business.

type Cert = { donation_id: number; donated_on: string; hospital: string; hospital_address: string;
              check_in_feeling: string; checked_in_at: string | null };

export default function Certificate() {
  const { donationId } = useParams<{ donationId: string }>();
  const router = useRouter();
  const [c, setC] = useState<Cert | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    get<Cert>(`/api/me/certificates/${donationId}`)
      .then(setC)
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) router.replace(`/donor?next=/certificate/${donationId}`);
        else setError(e.message);
      });
  }, [donationId, router]);

  async function checkIn(feeling: "fine" | "unwell") {
    await post(`/api/me/check-in/${donationId}`, { feeling });
    setNote(feeling === "fine" ? "Thank you. Nothing else needed." : "Thank you. Our team will call you today.");
    setC(await get<Cert>(`/api/me/certificates/${donationId}`));
  }

  if (error) return <><h1>Certificate</h1><p className="error">{error}</p><Link className="btn" href="/donor">Back to my page</Link></>;
  if (!c) return <p className="muted">Loading…</p>;

  const date = new Date(c.donated_on).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

  return (
    <>
      <p className="label">Donation #{c.donation_id}</p>
      <h1 style={{ marginBottom: 4 }}>Certificate of donation</h1>
      <p className="lead">For {date} at {c.hospital}.</p>

      <section className="card stack" style={{ marginTop: 20 }}>
        <p style={{ fontSize: "1.1rem", lineHeight: 1.6 }}>
          This is to record that a voluntary blood donation was made at <b>{c.hospital}</b>
          {c.hospital_address ? `, ${c.hospital_address}` : ""} on <b>{date}</b>, accompanied by BloodRide BD,
          who provide the transport and escort at no cost to the donor.
        </p>
        <p className="small">BloodRide BD never charges a donor, and never pays for blood. The family pays for the trip.</p>
      </section>

      <section className="card stack" style={{ marginTop: 20 }}>
        <b>Attendance letter</b>
        <p>Travelling to and from this donation took part of a working day. Please treat the absence as a
          medical appointment: it was a voluntary donation, arranged and escorted by BloodRide BD.</p>
        <p className="small">{date} · {c.hospital} · donation #{c.donation_id}</p>
      </section>

      <section className="card stack no-print" style={{ marginTop: 20 }}>
        <b>How are you feeling today?</b>
        {c.check_in_feeling !== "unknown" ? (
          <p className="small">You answered: {c.check_in_feeling}. You can answer again if that has changed.</p>
        ) : (
          <p className="small">One tap. An &ldquo;unwell&rdquo; answer reaches our team, and nobody else.</p>
        )}
        <div className="row">
          <button className="btn" onClick={() => checkIn("fine")}>I am fine</button>
          <button className="btn ghost" onClick={() => checkIn("unwell")}>I do not feel well</button>
        </div>
        {note && <p className="notice ok">{note}</p>}
      </section>

      <div className="row no-print" style={{ marginTop: 20 }}>
        <button className="btn red" onClick={() => window.print()}>Print both</button>
        <Link className="btn ghost" href="/donor">Back to my page</Link>
      </div>
    </>
  );
}
