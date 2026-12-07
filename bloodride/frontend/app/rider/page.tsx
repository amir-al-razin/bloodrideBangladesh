"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import SignIn from "@/components/sign-in";
import { get, getMe, post } from "@/lib/api";

// The rider's console (phase 1, slice 4). Built to be used with one thumb, standing next to a bike.
// Before accepting: the area and the distance only. After accepting: the codes and the hospital.

type Open = { mission_id: number; blood_group: string; urgency: string; hospital: string; area: string;
              distance_km: string; fare_bdt: number; est_km: string; est_min: number };
type Active = { mission_id: number; status: string; blood_group: string; urgency: string; hospital: string;
                hospital_address: string; donor_km: string; fare_bdt: number; est_km: string; est_min: number;
                pickup_code: string | null; dropoff_code: string | null; arrival_code: string | null;
                pickup_at: string | null; checklist_at: string | null; rest_minutes: number;
                rest_minutes_left: number; donor_phone: string | null };
type Trips = { active: Active[]; open: Open[] };
type Me = { full_name: string; plate_no: string; on_duty: boolean; rider_type: string };

const STATUS: Record<string, string> = {
  reserved: "Waiting for a rider", en_route: "On the way to the donor", at_hospital: "At the blood bank",
  donated: "Donation done", resting: "Resting", returning: "Taking the donor home", completed: "Completed",
};

export default function RiderPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [trips, setTrips] = useState<Trips | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [code, setCode] = useState("");
  const [check, setCheck] = useState({ helmet: false, phone_charged: false });

  const loadRider = useCallback(() => {
    get<Me>("/api/rider/me").then(setMe).catch(() => setMe(null));
    get<Trips>("/api/rider/trips")
      .then((t) => { setTrips(t); setError(""); })
      .catch((e) => setError(`Could not read your trips: ${(e as Error).message}`));
  }, []);
  const load = useCallback(() => {
    getMe().then((u) => (u?.account_type ? loadRider() : setMe(null))).catch(() => setMe(null));
  }, [loadRider]);
  useEffect(load, [load]);

  // Live SSE updates for the active trip (Bug 2): donor cancellation reaches the rider immediately.
  const activeMissionId = trips?.active[0]?.mission_id ?? null;
  useEffect(() => {
    if (!activeMissionId) return;
    const es = new EventSource(`/api/rider/trips/${activeMissionId}/events`);
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as { status?: string };
        if (msg.status === "cancelled") {
          setNote("The donor had to cancel this trip. You are free for the next one.");
          loadRider();
        } else if (msg.status) {
          loadRider();
        }
      } catch { /* ignore malformed heartbeat */ }
    };
    return () => es.close();
  }, [activeMissionId, loadRider]);

  async function toggle() {
    if (!me) return;
    await post("/api/rider/me/on-duty", { on_duty: !me.on_duty });
    load();
  }

  async function accept(mission_id: number) {
    setError(""); setNote("");
    try {
      const r = await post<{ fare_bdt: number; pickup_code: string }>(`/api/rider/trips/${mission_id}/accept`);
      setNote(`Trip yours. Pickup code ${r.pickup_code}. The fare is Tk ${r.fare_bdt}.`);
      load();
    } catch (err) {
      setError((err as Error).message);
      load();
    }
  }

  async function send(path: string) {
    setError(""); setNote("");
    try {
      await post(`/api/rider/trips/${path}`, { code });
      setCode("");
      setNote("Done.");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (!me) {
    return (
      <main className="wrap">
        <Link className="back" href="/">← BloodRide</Link>
        <h1>Rider console</h1>
        <p className="lead">For vetted BloodRide riders: go on duty, take a trip, and use the codes.</p>
        <div className="card" style={{ maxWidth: 420, marginTop: 20 }}>
          <SignIn onDone={load} hint="Demo: 01900000001 · password sprint2-login" />
        </div>
      </main>
    );
  }

  return (
    <main className="wrap">
      <Link className="back" href="/">← BloodRide</Link>
      <div className="spread">
        <div>
          <h1 style={{ marginBottom: 2 }}>{me.full_name}</h1>
          <span className="small">Bike {me.plate_no} · {me.rider_type}</span>
        </div>
        <button className={me.on_duty ? "btn ghost" : "btn red"} onClick={toggle}>
          {me.on_duty ? "Go off duty" : "Go on duty"}
        </button>
      </div>

      {note && <p className="notice ok">{note}</p>}
      {error && <p className="notice warn">{error}</p>}

      {trips?.active.map((t) => (
        <section className="card stack" key={t.mission_id} style={{ marginTop: 20 }}>
          <div className="spread">
            <b>{STATUS[t.status] ?? t.status}</b>
            <span className="tag">{t.blood_group}</span>
          </div>
          <p className="small">{t.hospital} · {t.hospital_address}</p>
          <p className="small">{t.est_km} km, about {t.est_min} min · fare Tk {t.fare_bdt}</p>
          {t.donor_phone && t.status === "en_route" && !t.pickup_at && (
            <div className="spread">
              <span className="small">Pickup contact (hidden after pickup)</span>
              <a className="btn sm" href={`tel:${t.donor_phone}`}>Call donor · {t.donor_phone}</a>
            </div>
          )}
          <div className="row" style={{ gap: 10 }}>
            <div className="card soft" style={{ flex: 1, textAlign: "center" }}>
              <span className="small">Pickup code</span>
              <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: 6 }}>{t.pickup_code ?? "----"}</div>
            </div>
            <div className="card soft" style={{ flex: 1, textAlign: "center" }}>
              <span className="small">Drop-off code</span>
              <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: 6 }}>{t.dropoff_code ?? "----"}</div>
            </div>
          </div>
          <p className="small">Ask the donor to read the code out loud. Never ask for their number.</p>

          {t.status === "en_route" && !t.checklist_at && (
            <div className="card soft stack">
              <b className="small">Before the donor gets on</b>
              <label className="check">
                <input type="checkbox" checked={check.helmet} onChange={(e) => setCheck({ ...check, helmet: e.target.checked })} />
                <span className="small">Spare helmet in the box</span>
              </label>
              <label className="check">
                <input type="checkbox" checked={check.phone_charged} onChange={(e) => setCheck({ ...check, phone_charged: e.target.checked })} />
                <span className="small">Phone charged enough for the map</span>
              </label>
              <button className="btn sm" disabled={!check.helmet || !check.phone_charged}
                      onClick={async () => {
                        await post(`/api/rider/trips/${t.mission_id}/checklist`, check);
                        setNote("Checklist saved. You can take the donor now.");
                        load();
                      }}>
                Checklist done
              </button>
            </div>
          )}

          {t.status === "en_route" && t.pickup_at && (
            <p className="notice ok">Picked up. Take the donor to the blood bank counter at {t.hospital}.</p>
          )}

          {t.status === "en_route" && !t.pickup_at && (
            <div className="row" style={{ gap: 8 }}>
              <input className="input" inputMode="numeric" maxLength={4} placeholder="4 digits from the donor"
                     value={code} onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, ""))} />
              <button className="btn" disabled={code.length !== 4} onClick={() => send(`${t.mission_id}/pickup`)}>
                Picked up
              </button>
            </div>
          )}
          {t.status === "resting" && (
            <div className="stack">
              <p className="small">
                {t.rest_minutes_left > 0
                  ? `The donor is resting. ${t.rest_minutes_left} minutes left before you can take them home.`
                  : "Rest is over. Take them home when they are ready."}
              </p>
              <button className="btn red" disabled={t.rest_minutes_left > 0}
                      onClick={async () => {
                        setError(""); setNote("");
                        try {
                          const r = await post<{ fare_bdt: number }>(`/api/rider/trips/${t.mission_id}/return`);
                          setNote(`Way home unlocked. Fare Tk ${r.fare_bdt}.`);
                          load();
                        } catch (err) {
                          setError((err as Error).message);
                        }
                      }}>
                {t.rest_minutes_left > 0 ? `Locked, ${t.rest_minutes_left} min` : "Take the donor home"}
              </button>
            </div>
          )}

          {t.status === "returning" && (
            <div className="row" style={{ gap: 8 }}>
              <input className="input" inputMode="numeric" maxLength={4} placeholder="Drop-off code"
                     value={code} onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, ""))} />
              <button className="btn" disabled={code.length !== 4} onClick={() => send(`${t.mission_id}/drop-off`)}>
                Trip done
              </button>
            </div>
          )}
        </section>
      ))}

      <h2 style={{ marginTop: 30 }}>Trips near you</h2>
      {trips?.open.length === 0 && (
        <p className="small">{me.on_duty ? "Nothing waiting right now. Keep this open." : "Go on duty to see trips."}</p>
      )}
      {trips?.open.map((t) => (
        <section className="card stack" key={t.mission_id} style={{ marginTop: 14 }}>
          <div className="spread">
            <b>{t.area} · {t.distance_km} km</b>
            <span className="tag red">{t.blood_group}</span>
          </div>
          <p className="small">{t.hospital} · {t.est_km} km, about {t.est_min} min · fare Tk {t.fare_bdt}</p>
          <button className="btn red block" onClick={() => accept(t.mission_id)}>Take this trip</button>
        </section>
      ))}
    </main>
  );
}
