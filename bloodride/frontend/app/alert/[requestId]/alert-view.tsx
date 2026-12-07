"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiError, get, post, when } from "@/lib/api";
import HealthCheck from "./health-check";
import Thread from "./thread";

type AlertData = {
  request_id: number; donor: string; distance_km: string; round_no: number; response: string; seen_at: string | null;
  blood_group: string; bags_needed: number; urgency: string; needed_by: string; request_status: string;
  hospital: string; address: string; lat: number; lng: number; bags_filled: number;
  mission_id: number | null; mission_status: string | null; travel_mode: string | null; arrival_code: string | null;
  pickup_at: string | null; donated_at: string | null; rest_minutes: number | null;
  rest_minutes_left: number | null; car_booked_at: string | null; return_fare: number | null;
  rider_card: string | null;
};

const URGENCY: Record<string, string> = { emergency: "Emergency", urgent: "Urgent, today", scheduled: "Scheduled" };

export default function AlertView() {
  const { requestId } = useParams<{ requestId: string }>();
  const router = useRouter();
  const [a, setA] = useState<AlertData | null>(null);
  const [needsRide, setNeedsRide] = useState<boolean>(false);
  const [pickupConsent, setPickupConsent] = useState<boolean>(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ kind: string; message: string } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    get<AlertData>(`/api/alerts/${requestId}`)
      .then((d) => { setA(d); setNeedsRide(Number(d.distance_km) > 3); post(`/api/alerts/${requestId}/seen`).catch(() => {}); })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) router.replace(`/donor?next=/alert/${requestId}`);
        else setError(e.message);
      });
  }, [requestId, router]);

  async function answer(yes: boolean) {
    setBusy(true);
    setError("");
    try {
      let payload: Record<string, unknown> | undefined;
      if (yes) {
        payload = { needs_ride: needsRide, pickup_consent: needsRide && pickupConsent };
        if (needsRide && pickupConsent && typeof navigator !== "undefined" && "geolocation" in navigator) {
          const coords = await new Promise<{ lat: number; lng: number } | null>((resolve) => {
            navigator.geolocation.getCurrentPosition(
              (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
              () => resolve(null),
              { enableHighAccuracy: true, timeout: 5000 }
            );
          });
          if (coords) {
            payload.lat = coords.lat;
            payload.lng = coords.lng;
          }
        }
      }
      const res = await post<{ result: string; message: string }>(
        `/api/alerts/${requestId}/${yes ? "accept" : "decline"}`,
        payload
      );
      setResult({ kind: res.result, message: res.message });
      setA(await get<AlertData>(`/api/alerts/${requestId}`));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function cancelTrip() {
    setBusy(true);
    setError("");
    try {
      const res = await post<{ cancelled: boolean; message: string }>(`/api/alerts/${requestId}/cancel`);
      setResult({ kind: "declined", message: res.message });
      setA(await get<AlertData>(`/api/alerts/${requestId}`));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (error && !a) return <><h1>Request not found</h1><p className="error">{error}</p><Link className="btn" style={{ marginTop: 16 }} href="/donor">Back to my requests</Link></>;
  if (!a) return <p className="muted">Loading the request…</p>;

  const closed = !["open", "searching"].includes(a.request_status) && a.response === "pending";
  const full = a.bags_filled >= a.bags_needed;
  const maps = `https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lng}`;

  return (
    <>
      <p className="label">{URGENCY[a.urgency] ?? a.urgency} · blood request</p>
      <div className="row" style={{ alignItems: "center" }}>
        <div className="group-badge">{a.blood_group}</div>
        <div>
          <h1 style={{ fontSize: "clamp(1.8rem, 5vw, 2.6rem)" }}>{a.hospital}</h1>
          <p className="muted" style={{ fontWeight: 600 }}>{a.address} · {a.distance_km} km from you</p>
        </div>
      </div>

      <dl className="card facts" style={{ marginTop: 24 }}>
        <dt>Needed by</dt><dd>{when(a.needed_by)}</dd>
        <dt>Bags</dt><dd>{a.bags_filled} of {a.bags_needed} found</dd>
        <dt>Approved</dt><dd>Checked by the hospital’s blood bank</dd>
      </dl>

      {result && (
        <div className={`notice ${result.kind === "accepted" ? "ok" : result.kind === "backup" ? "warn" : ""}`} style={{ marginTop: 20 }} role="status">
          <b>{result.message}</b>
        </div>
      )}

      {a.response === "pending" && !closed && (
        <section className="card accent" style={{ marginTop: 20 }}>
          <h2>Can you donate?</h2>
          <p className="muted" style={{ marginTop: 6 }}>
            {full ? "Enough donors have said yes. You can still join the backup list in case someone can’t make it." : "The first donor to say yes is reserved for this patient."}
          </p>
          <HealthCheck requestId={a.request_id} onReady={() => setBusy(false)} />
          <label className="check" style={{ marginTop: 14 }}>
            <input type="checkbox" checked={needsRide} onChange={(e) => setNeedsRide(e.target.checked)} />
            <span>Send a BloodRide rider to pick me up (untick if you&rsquo;ll go yourself)</span>
          </label>
          {needsRide && (
            <label className="check" style={{ marginTop: 8 }}>
              <input type="checkbox" checked={pickupConsent} onChange={(e) => setPickupConsent(e.target.checked)} />
              <span>Share my pickup location with the assigned rider (hidden automatically after pickup)</span>
            </label>
          )}
          <div className="row" style={{ marginTop: 16 }}>
            <button className="btn red lg" disabled={busy} onClick={() => answer(true)}>{full ? "Join the backup list" : "I can donate"}</button>
            <button className="btn ghost" disabled={busy} onClick={() => answer(false)}>Not this time</button>
          </div>
          <p className="small" style={{ marginTop: 14 }}>Only say yes if you can reach the hospital in time. Blood is free; never accept money.</p>
        </section>
      )}

      {a.response === "accepted" && (
        <section className="card accent stack" style={{ marginTop: 20 }}>
          <h2>{a.mission_status === "reserved"
               ? (a.travel_mode === "self" ? "You’re reserved · head to the blood bank counter" : "We are finding a rider for you") :
               a.mission_status === "en_route" ? "A rider is coming to you" :
               a.mission_status === "at_hospital" ? "You are at the blood bank" :
               a.mission_status === "resting" ? "Resting, then the ride home" :
               a.mission_status === "returning" ? "On the way home" :
               a.mission_status === "completed" ? "Done. Thank you." : "You’re reserved. Thank you."}</h2>

          {a.rider_card && <p className="muted">Your rider: {a.rider_card}</p>}
          {a.car_booked_at && <p className="muted">No rider was free, so we booked and paid for a car for you.</p>}

          {a.arrival_code && a.mission_status !== "completed" && (
            <div className="card soft" style={{ textAlign: "center", padding: "18px 0" }}>
              <span className="small">Show this at the blood bank counter</span>
              <div style={{ fontSize: 40, fontWeight: 800, letterSpacing: 10 }}>{a.arrival_code}</div>
            </div>
          )}

          {a.mission_status === "resting" && (
            <p className="notice ok">
              {a.rest_minutes_left && a.rest_minutes_left > 0
                ? `${a.rest_minutes_left} minutes of rest left. The ride home unlocks by itself. Have some juice.`
                : "Your rest is over. The ride home is ready."}
            </p>
          )}
          {a.mission_status === "returning" && a.return_fare && (
            <p className="small">The ride home is booked, Tk {a.return_fare}. You pay nothing.</p>
          )}

          {a.mission_status === "en_route" && (
            <a className="btn red" href={maps} target="_blank" rel="noreferrer">Directions to the hospital</a>
          )}
          {(a.mission_status === "reserved" || a.mission_status === "en_route") && (
            <button className="btn ghost sm" disabled={busy} onClick={cancelTrip}>I cannot come anymore</button>
          )}
          <p className="small">Messages from the family appear here, and never as a phone number.</p>
        </section>
      )}
      {a.response === "backup" && !result && <p className="notice warn" style={{ marginTop: 20 }}>You’re on the backup list. We’ll tell you if you’re needed.</p>}
      {a.response === "declined" && !result && <p className="notice" style={{ marginTop: 20 }}>You said you can’t this time. Thanks for letting us know.</p>}
      {closed && <p className="notice" style={{ marginTop: 20 }}>This request is closed. Thank you for checking.</p>}
      {error && <p className="error">{error}</p>}

      <section className="card" style={{ marginTop: 20 }}>
        <div className="spread">
          <span className="small">
            If anything about this feels wrong, say so. Two people reporting the same family blocks
            their number. Nobody is told who reported.
          </span>
          <div className="row">
            <button className="btn ghost sm" onClick={async () => {
              await post(`/api/alerts/${requestId}/call-me`, { note: "asked from the app" });
              alert("Our team has your number and will call you.");
            }}>Ask us to call</button>
            <select className="input" style={{ width: 150 }} defaultValue=""
                    onChange={async (e) => {
                      if (!e.target.value) return;
                      await post(`/api/alerts/${requestId}/report`, { reason: e.target.value });
                      alert("Recorded. Nobody is told who reported.");
                      e.target.value = "";
                    }}>
              <option value="">Report…</option>
              <option value="pressure">Pressure or begging</option>
              <option value="spam">Spam or fake</option>
              <option value="offensive">Offensive</option>
              <option value="other">Something else</option>
            </select>
          </div>
        </div>
      </section>

      {a.response === "accepted" && a.mission_id && <Thread requestId={a.request_id} closed={["completed", "cancelled"].includes(a.mission_status ?? "") || ["closed", "cancelled"].includes(a.request_status)} />}

      <Link className="btn ghost" style={{ marginTop: 28 }} href="/donor">All my requests</Link>
    </>
  );
}
