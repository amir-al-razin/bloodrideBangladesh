"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { get, type Hospital } from "@/lib/api";
import { useLang } from "@/lib/i18n";

function isUmch(name: string): boolean {
  return /united medical|umch/i.test(name);
}

export default function HospitalList() {
  const { tx } = useLang();
  const [hospitals, setHospitals] = useState<Hospital[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    get<Hospital[]>("/api/hospitals")
      .then((list) => {
        // Place United Medical College Hospital first when present
        const sorted = [...list].sort((a, b) => Number(isUmch(b.name)) - Number(isUmch(a.name)));
        setHospitals(sorted);
      })
      .catch(() => setError(tx("Could not reach the BloodRide server", "BloodRide সার্ভারে পৌঁছানো যাচ্ছে না")));
  }, [tx]);

  if (error) return <p className="error" role="alert">{error}</p>;
  if (!hospitals) return <p className="muted" style={{ marginTop: 20 }}>{tx("Loading hospitals...", "হাসপাতাল লোড হচ্ছে...")}</p>;

  return (
    <div className="card" style={{ marginTop: 24 }}>
      <ul className="list divider-list">
        {hospitals.map((h) => (
          <li key={h.hospital_id}>
            <span style={{ minWidth: 0, flex: "1 1 260px" }}>
              <span className="row" style={{ gap: 8 }}>
                <b>{h.name}</b>
                {isUmch(h.name) && <span className="pill-badge crimson">{tx("UMCH Pilot", "UMCH পাইলট")}</span>}
              </span>
              <span className="small" style={{ display: "block", marginTop: 2 }}>{h.address}</span>
            </span>
            <Link className="btn sm" href={`/poster/${h.hospital_id}`}>{tx("Open poster", "পোস্টার খুলুন")}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
