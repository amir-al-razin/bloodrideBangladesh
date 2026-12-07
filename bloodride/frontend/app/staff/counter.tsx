"use client";

import { useCallback, useEffect, useState } from "react";
import { get, post, when } from "@/lib/api";

// The blood bank counter (phase 1, slice 5). The donor shows a four-digit code, staff confirm the
// arrival, the lab does its check, and then one of three buttons. No reason is ever typed.

type Mission = {
  mission_id: number; request_id: number; donor_first_name: string; blood_group: string;
  status: string; travel_mode: string; car_booked_at: string | null; pickup_at: string | null;
  donated_at: string | null; rest_minutes_left: number | null; fare_leg1: number | null;
  fare_leg2: number | null; hospital: string;
};

const WHAT: Record<string, string> = {
  en_route: "On the way, code not yet shown",
  at_hospital: "At the counter, waiting for the lab",
  resting: "Donated, resting",
  returning: "On the way home",
};

export default function Counter() {
  const [rows, setRows] = useState<Mission[]>([]);
  const [codes, setCodes] = useState<Record<number, string>>({});
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    get<Mission[]>("/api/staff/counter")
      .then((r) => { setRows(r); setError(""); })
      .catch((e) => setError(`Could not read the counter: ${(e as Error).message}`));
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [load]);

  async function act(mission_id: number, path: string, body: object) {
    setError(""); setNote("");
    try {
      const res = await post<{ status: string }>(`/api/staff/missions/${mission_id}/${path}`, body);
      setNote(res.status === "at_hospital" ? "Arrival confirmed. The lab takes it from here."
        : res.status === "resting" ? "Donation recorded. The donor rests for 20 minutes, then the ride home unlocks."
        : res.status === "failed_screening" ? "Recorded. This donor will not be alerted again for now."
        : "Recorded.");
      setCodes((c) => ({ ...c, [mission_id]: "" }));
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function sweepStale() {
    setError(""); setNote("");
    try {
      const res = await post<{ swept: number }>("/api/staff/counter/sweep", { stale_hours: 6 });
      setNote(res.swept > 0
        ? `Cleared ${res.swept} stale ${res.swept === 1 ? "mission" : "missions"} older than 6 hours.`
        : "No stale missions older than 6 hours.");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <section style={{ marginTop: 40 }}>
      <div className="spread">
        <h2>At the counter {rows.length > 0 && <span className="count">{rows.length}</span>}</h2>
        {rows.length > 0 && (
          <button className="btn ghost sm" onClick={sweepStale}>Clear stale missions</button>
        )}
      </div>
      {note && <p className="notice ok">{note}</p>}
      {error && <p className="error">{error}</p>}
      {rows.length === 0 && <p className="card soft" style={{ marginTop: 14 }}>Nobody is on the way right now.</p>}

      {rows.map((m) => (
        <article className="card stack" key={m.mission_id} style={{ marginTop: 16 }}>
          <div className="spread">
            <span className="row nowrap">
              <span className="group-badge sm">{m.blood_group}</span>
              <span>
                <b>{m.donor_first_name}</b>
                <span className="small" style={{ display: "block" }}>
                  {WHAT[m.status] ?? m.status}
                  {m.pickup_at ? ` · picked up ${when(m.pickup_at)}` : ""}
                  {m.car_booked_at ? " · a car was booked and paid for" : ""}
                </span>
              </span>
            </span>
            <span className="tag">{m.status === "at_hospital" ? "At the counter" : m.status.replace("_", " ")}</span>
          </div>

          {(m.status === "en_route" || (m.status === "reserved" && m.travel_mode === "self")) && (
            <div className="row" style={{ gap: 8 }}>
              <input className="input" inputMode="numeric" maxLength={4} placeholder="Arrival code from the donor's phone"
                     value={codes[m.mission_id] ?? ""}
                     onChange={(e) => setCodes({ ...codes, [m.mission_id]: e.target.value.replace(/[^0-9]/g, "") })} />
              <button className="btn" disabled={(codes[m.mission_id] ?? "").length !== 4}
                      onClick={() => act(m.mission_id, "arrival", { code: codes[m.mission_id] })}>
                Confirm arrival
              </button>
            </div>
          )}

          {m.status === "at_hospital" && (
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <button className="btn red" onClick={() => act(m.mission_id, "outcome", { outcome: "donated" })}>Donated</button>
              <button className="btn ghost" onClick={() => act(m.mission_id, "outcome", { outcome: "not_today" })}>Not today</button>
              <button className="btn ghost" onClick={() => act(m.mission_id, "outcome", { outcome: "cannot_accept" })}>Cannot accept</button>
            </div>
          )}

          {m.status === "resting" && (
            <p className="small">
              {m.rest_minutes_left && m.rest_minutes_left > 0
                ? `${m.rest_minutes_left} minutes of rest left before the ride home unlocks.`
                : "Rest finished. The rider can take them home."}
              {m.fare_leg1 ? ` Fare leg 1: Tk ${m.fare_leg1}.` : ""}
            </p>
          )}

          {m.status === "returning" && <p className="small">On the way home. The drop-off code closes the trip.</p>}
        </article>
      ))}
    </section>
  );
}
