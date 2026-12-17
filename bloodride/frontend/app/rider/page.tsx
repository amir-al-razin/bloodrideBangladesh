"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import SignIn from "@/components/sign-in";
import AccountSecurity from "@/components/account-security";
import PinPad from "@/components/pin-pad";
import LoadingCards from "@/components/loading";
import { ApiError, get, getMe, post, when } from "@/lib/api";
import { enumLabel, errorText, useLang } from "@/lib/i18n";
import RiderMap from "./rider-map";

// Rider operate cockpit built for bright Dhaka sunlight and one-handed mobile use.
// Security invariant: verification codes belong strictly to the donor and are never displayed here.

type OpenTrip = {
  mission_id: number;
  blood_group: string;
  urgency: string;
  hospital: string;
  area: string | null;
  pickup_distance_km: string | null;
  distance_km: string;
  fare_bdt: number;
  est_km: string;
  est_min: number;
};

type ActiveTripSummary = {
  mission_id: number;
  status: string;
  blood_group: string;
  urgency: string;
  hospital: string;
  hospital_address: string;
  donor_km: string;
  fare_bdt: number;
  est_km: string;
  est_min: number;
  pickup_at: string | null;
  checklist_at: string | null;
  rest_minutes: number;
  donated_at: string | null;
  code_attempts: number;
  code_locked_at: string | null;
  donor_phone: string | null;
  rest_minutes_left: number;
};

type ActiveTripDetail = {
  mission_id: number;
  status: string;
  travel_mode: string | null;
  pickup_at: string | null;
  checklist_at: string | null;
  rest_minutes: number;
  donated_at: string | null;
  code_attempts: number;
  code_locked_at: string | null;
  rest_minutes_left: number;
  donor_first_name: string;
  pickup_landmark: string | null;
  donor_phone: string | null;
  blood_group: string;
  urgency: string;
  hospital: string;
  hospital_address: string;
  lat: number;
  lng: number;
  rider_lat: number | null;
  rider_lng: number | null;
  donor_lat: number | null;
  donor_lng: number | null;
  pickup_location_shared: boolean;
  quoted_fare_bdt: number | null;
  est_km: string | null;
  est_min: number | null;
};

type TripsResponse = { active: ActiveTripSummary[]; open: OpenTrip[] };

type PayoutSummary = {
  earned_bdt: number;
  leg1_count: number;
  leg2_count: number;
  entries_count: number;
};

type RiderMe = {
  full_name: string;
  plate_no: string;
  on_duty: boolean;
  rider_type: string;
  payout_summary?: PayoutSummary;
};

type PayoutEntry = {
  entry_id: number;
  mission_id: number;
  leg_no: number;
  kind: string;
  amount_bdt: number;
  created_at: string;
  mission_status: string;
  blood_group: string;
  hospital: string;
};

type PayoutsResponse = {
  entries: PayoutEntry[];
  total_bdt: number;
};

type GpsStatus = "idle" | "checking" | "granted" | "denied" | "unavailable";

const STATUS_LABEL: Record<string, [string, string]> = {
  reserved: ["Assigned to you", "আপনাকে দেওয়া হয়েছে"],
  en_route: ["On the way to donor", "ডোনারকে আনতে যাচ্ছেন"],
  at_hospital: ["At the blood bank", "হাসপাতালে যাচ্ছেন"],
  donated: ["Donation complete", "রক্তদান সম্পন্ন"],
  resting: ["Donor resting (20 min)", "ডোনার বিশ্রামে আছেন"],
  returning: ["Taking donor home", "ডোনারকে বাসায় পৌঁছে দিচ্ছেন"],
  completed: ["Completed", "সম্পন্ন"],
};

function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export default function RiderPage() {
  const { lang, tx } = useLang();
  const [me, setMe] = useState<RiderMe | null | undefined>(undefined);
  const [trips, setTrips] = useState<TripsResponse | null>(null);
  const [detail, setDetail] = useState<ActiveTripDetail | null>(null);
  const [payouts, setPayouts] = useState<PayoutsResponse | null>(null);
  const [gpsStatus, setGpsStatus] = useState<GpsStatus>(() =>
    typeof navigator === "undefined" || !("geolocation" in navigator) ? "unavailable" : "idle"
  );
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [nowMs, setNowMs] = useState<number>(0);

  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [pinEntry, setPinEntry] = useState("");
  const [check, setCheck] = useState({ helmet: false, phone_charged: false });
  const [busy, setBusy] = useState(false);
  // Which trip is being taken right now: the button says so while the server computes the route.
  const [acceptingId, setAcceptingId] = useState<number | null>(null);
  // The desk number, so a rider with a locked code or a bad pin has somewhere to call.
  const [opsContact, setOpsContact] = useState<{ name?: string | null; phone?: string | null } | null>(null);

  const loadTripsAndDetail = useCallback((lat?: number, lng?: number) => {
    const query = lat != null && lng != null ? `?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}` : "";
    get<TripsResponse>(`/api/rider/trips${query}`)
      .then((t) => {
        setTrips(t);
        setError("");
        const firstId = t.active[0]?.mission_id;
        if (firstId) {
          try {
            const raw = window.localStorage.getItem(`br_rider_checklist_${firstId}`);
            if (raw) setCheck(JSON.parse(raw) as { helmet: boolean; phone_charged: boolean });
          } catch {
            // a corrupted value is the same as no value
          }
          get<ActiveTripDetail>(`/api/rider/trips/${firstId}`)
            .then(setDetail)
            .catch(() => setDetail(null));
        } else {
          setDetail(null);
        }
      })
      .catch((e) => setError(errorText(e, lang)));
  }, [lang]);

  const loadRider = useCallback((lat?: number, lng?: number) => {
    get<RiderMe>("/api/rider/me")
      .then(setMe)
      .catch(() => setMe(null));
    get<PayoutsResponse>("/api/rider/payouts")
      .then((p) => {
        setPayouts(p);
        setNowMs(Date.now());
      })
      .catch(() => {});
    loadTripsAndDetail(lat, lng);
  }, [loadTripsAndDetail]);

  useEffect(() => {
    get<{ name?: string | null; phone?: string | null }>("/api/rider/ops-contact")
      .then(setOpsContact)
      .catch(() => setOpsContact(null));
  }, []);

  /**
   * The open-trip board used to run its load once on mount, so a dispatch that arrived while the
   * rider had the page open stayed invisible until a manual reload (audit 10B P1-1). On duty, the
   * board now refreshes itself every 15 seconds, the same cadence the ops desk uses.
   */
  useEffect(() => {
    if (!me?.on_duty) return;
    const timer = setInterval(() => loadRider(coords?.lat, coords?.lng), 15_000);
    return () => clearInterval(timer);
  }, [me?.on_duty, loadRider, coords?.lat, coords?.lng]);

  /** Write the tick through to this device so a reload does not undo a safety check. */
  function updateCheck(next: { helmet: boolean; phone_charged: boolean }) {
    setCheck(next);
    const id = trips?.active[0]?.mission_id;
    if (!id) return;
    try {
      window.localStorage.setItem(`br_rider_checklist_${id}`, JSON.stringify(next));
    } catch {
      // private mode: the tick still holds for this page view
    }
  }

  const load = useCallback(() => {
    getMe()
      .then((u) => (u?.account_type ? loadRider(coords?.lat, coords?.lng) : setMe(null)))
      .catch(() => setMe(null));
  }, [loadRider, coords]);

  useEffect(() => {
    load();
    // Initial load only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const requestGps = useCallback((reportToServer = false) => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setGpsStatus("unavailable");
      return;
    }
    setGpsStatus("checking");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setCoords(next);
        setGpsStatus("granted");
        loadTripsAndDetail(next.lat, next.lng);
        if (reportToServer) {
          post("/api/rider/me/location", next).catch(() => {});
        }
      },
      () => {
        setGpsStatus("denied");
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15_000 }
    );
  }, [loadTripsAndDetail]);

  const hasMe = Boolean(me);
  const hasActiveTripsRef = useRef(false);
  useEffect(() => {
    hasActiveTripsRef.current = Boolean(trips?.active.length);
  }, [trips]);

  useEffect(() => {
    if (!hasMe) return;
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) return;
    let cancelled = false;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (cancelled) return;
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setCoords(next);
        setGpsStatus("granted");
        loadTripsAndDetail(next.lat, next.lng);
        if (hasActiveTripsRef.current) {
          post("/api/rider/me/location", next).catch(() => {});
        }
      },
      () => {
        if (!cancelled) setGpsStatus("denied");
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15_000 }
    );
    return () => {
      cancelled = true;
    };
  }, [hasMe, loadTripsAndDetail]);

  const activeMissionId = trips?.active[0]?.mission_id ?? null;

  // Periodic location push only while on an active trip (server enforces BR038 off-trip).
  useEffect(() => {
    if (!activeMissionId || gpsStatus !== "granted") return;
    const pushPos = () => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          setCoords(next);
          post("/api/rider/me/location", next).catch(() => {});
        },
        () => setGpsStatus("denied"),
        { enableHighAccuracy: true, timeout: 8000 }
      );
    };
    pushPos();
    const timer = setInterval(pushPos, 15_000);
    return () => clearInterval(timer);
  }, [activeMissionId, gpsStatus]);

  // Real-time SSE listener so donor cancellation or hospital counter updates reflect immediately.
  useEffect(() => {
    if (!activeMissionId) return;
    const es = new EventSource(`/api/rider/trips/${activeMissionId}/events`);
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as { status?: string };
        if (msg.status === "cancelled") {
          setNote(tx("The donor had to cancel this trip. You are free for the next one.", "ডোনার এই ট্রিপ বাতিল করেছেন। পরের ট্রিপের জন্য আপনি প্রস্তুত।"));
          setPinEntry("");
          loadRider(coords?.lat, coords?.lng);
        } else if (msg.status) {
          loadRider(coords?.lat, coords?.lng);
        }
      } catch {
        // Ignore malformed SSE heartbeats
      }
    };
    return () => es.close();
  }, [activeMissionId, loadRider, coords, tx]);

  // Live 1-second countdown during mandatory 20-minute post-donation rest.
  const activeTrip = trips?.active[0] ?? null;
  useEffect(() => {
    if (!activeTrip || activeTrip.status !== "resting") return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [activeTrip]);

  const restSecondsLeft = (() => {
    if (!activeTrip || activeTrip.status !== "resting") return 0;
    if (nowMs > 0 && activeTrip.donated_at && activeTrip.rest_minutes) {
      const endMs = new Date(activeTrip.donated_at.replace(" ", "T")).getTime() + activeTrip.rest_minutes * 60_000;
      return Math.max(0, Math.round((endMs - nowMs) / 1000));
    }
    return Math.max(0, activeTrip.rest_minutes_left * 60);
  })();

  async function toggleDuty() {
    if (!me) return;
    setBusy(true);
    try {
      await post("/api/rider/me/on-duty", { on_duty: !me.on_duty });
      loadRider(coords?.lat, coords?.lng);
    } finally {
      setBusy(false);
    }
  }

  async function acceptTrip(missionId: number) {
    setError("");
    setNote("");
    setBusy(true);
    setAcceptingId(missionId);
    try {
      const r = await post<{ fare_bdt: number; est_km: number | string }>(`/api/rider/trips/${missionId}/accept`);
      setNote(
        tx(
          `Trip assigned. Ask the donor to read their 4-digit code out loud at pickup. Outbound fare: Tk ${r.fare_bdt}.`,
          `ট্রিপ দেওয়া হয়েছে। পিকআপের সময় ডোনারকে তাঁর ৪ সংখ্যার কোড জোরে বলতে বলুন। যাওয়ার ভাড়া: Tk ${r.fare_bdt}।`,
        ),
      );
      setCheck({ helmet: false, phone_charged: false });
      loadRider(coords?.lat, coords?.lng);
    } catch (err) {
      setError(errorText(err, lang));
      loadRider(coords?.lat, coords?.lng);
    } finally {
      setBusy(false);
      setAcceptingId(null);
    }
  }

  async function submitCode(missionId: number, action: "pickup" | "drop-off") {
    setError("");
    setNote("");
    setBusy(true);
    try {
      // Refresh GPS right before submitting geofenced verification code
      if (coords) {
        await post("/api/rider/me/location", coords).catch(() => {});
      }
      await post(`/api/rider/trips/${missionId}/${action}`, { code: pinEntry });
      setPinEntry("");
      setNote(
        action === "pickup"
          ? tx("Pickup confirmed. Take the donor to the hospital blood bank counter.", "পিকআপ নিশ্চিত। ডোনারকে হাসপাতালের ব্লাড ব্যাংক কাউন্টারে নিয়ে যান।")
          : tx("Drop-off confirmed. Mission complete and Leg-2 payout recorded.", "ড্রপ-অফ নিশ্চিত। মিশন সম্পন্ন, দ্বিতীয় ধাপের পেমেন্ট নথিভুক্ত হয়েছে।")
      );
      loadRider(coords?.lat, coords?.lng);
    } catch (err) {
      if (err instanceof ApiError && err.code === "code_locked") {
        setError(
          tx(
            "Code entry locked after 5 failed attempts (BR039). Please contact BloodRide ops immediately.",
            "৫ বার ভুল কোডে এন্ট্রি লক হয়েছে (BR039)। সঙ্গে সঙ্গে BloodRide অপস টিমকে জানান।",
          ),
        );
      } else if (err instanceof ApiError && err.code === "rider_too_far") {
        setError(
          tx(
            `${errorText(err, lang)} (BR046: within 300 m for pickup, 350 m for drop-off, with GPS on.)`,
            `${errorText(err, lang)} (BR046: পিকআপে ৩০০ মিটার, ড্রপ-অফে ৩৫০ মিটারের মধ্যে যান এবং জিপিএস চালু রাখুন।)`,
          ),
        );
      } else if (err instanceof ApiError && err.code === "code_mismatch") {
        setError(tx(`${errorText(err, lang)} Wait for the donor to read all 4 digits again.`, `${errorText(err, lang)} ডোনারকে আবার চারটি সংখ্যা বলতে বলুন।`));
      } else {
        setError(errorText(err, lang));
      }
      loadRider(coords?.lat, coords?.lng);
    } finally {
      setBusy(false);
    }
  }

  if (me === undefined) {
    return (
      <main className="container narrow">
        <LoadingCards rows={3} />
      </main>
    );
  }

  if (!me) {
    return (
      <main className="container narrow">
        <Link className="linklike" href="/">{tx("Back to BloodRide", "BloodRide-এ ফিরুন")}</Link>
        <h1 style={{ marginTop: 8 }}>{tx("Rider console", "রাইডার কনসোল")}</h1>
        <p className="lead">
          {tx(
            "For vetted BloodRide riders: go on duty, take a trip, and verify handovers with donor-held codes.",
            "যাচাই করা BloodRide রাইডারদের জন্য: ডিউটিতে যান, ট্রিপ নিন, আর ডোনারের কাছে থাকা কোড দিয়ে হ্যান্ডওভার যাচাই করুন।",
          )}
        </p>
        <div className="card" style={{ maxWidth: 440, marginTop: 20 }}>
          <SignIn
            onDone={load}
            hint={tx("Demo: 01900000001 - password sprint2-login", "ডেমো: 01900000001 - পাসওয়ার্ড sprint2-login")}
          />
        </div>
      </main>
    );
  }

  const totalEarningsBdt = payouts?.total_bdt ?? me.payout_summary?.earned_bdt ?? 0;
  const sevenDaysAgo = nowMs > 0 ? nowMs - 7 * 24 * 60 * 60 * 1000 : Infinity;
  const weekEarningsBdt = (payouts?.entries ?? [])
    .filter((e) => new Date(e.created_at.replace(" ", "T")).getTime() >= sevenDaysAgo)
    .reduce((acc, e) => acc + e.amount_bdt, 0);

  return (
    <main className="container narrow stack">
      <div className="spread">
        <div>
          <h1 style={{ fontSize: "clamp(1.75rem, 4.5vw, 2.3rem)" }}>{me.full_name}</h1>
          <span className="small tabular">
            {tx("Bike", "বাইক")} {me.plate_no} - {enumLabel("rider_type", me.rider_type, lang)}
          </span>
        </div>
        <button
          className={me.on_duty ? "btn ghost" : "btn red"}
          type="button"
          disabled={busy}
          onClick={toggleDuty}
        >
          {me.on_duty ? tx("Go off duty", "ডিউটির বাইরে যান") : tx("Go on duty", "ডিউটিতে আছি")}
        </button>
      </div>

      {/* Explicit GPS Location Permission Status & Recovery Banner */}
      {gpsStatus === "denied" && (
        <div className="banner crimson" role="alert">
          <div>
            <b>{tx("Location access is blocked", "লোকেশন বন্ধ আছে")}</b>
            <span className="small" style={{ display: "block" }}>
              {tx(
                "Without GPS, pickup distances cannot sort, live route sharing pauses, and the 300 m pickup / 350 m drop-off code checks (BR046) will fail.",
                "জিপিএস ছাড়া পিকআপের দূরত্ব সাজানো যাবে না, লাইভ রুট বন্ধ থাকবে, আর পিকআপে ৩০০ মিটার / ড্রপ-অফে ৩৫০ মিটারের কোড যাচাই (BR046) ব্যর্থ হবে।",
              )}
            </span>
          </div>
          <button className="btn red sm" type="button" onClick={() => requestGps(Boolean(activeMissionId))}>
            {tx("Retry GPS", "জিপিএস আবার চেষ্টা")}
          </button>
        </div>
      )}
      {gpsStatus === "unavailable" && (
        <div className="banner ochre" role="status">
          <span>
            {tx(
              "GPS is unavailable on this browser. Geofenced code checks require a phone with location services.",
              "এই ব্রাউজারে জিপিএস নেই। জিওফেন্স কোড যাচাইয়ের জন্য লোকেশন চালু থাকা ফোন দরকার।",
            )}
          </span>
        </div>
      )}
      {gpsStatus === "granted" && coords && (
        <div className="row spread" style={{ padding: "6px 0" }}>
          <span className="pill-badge emerald">{tx("GPS active", "জিপিএস চালু")}</span>
          <button className="btn ghost sm" type="button" onClick={() => requestGps(Boolean(activeMissionId))}>
            {tx("Refresh location", "লোকেশন রিফ্রেশ")}
          </button>
        </div>
      )}

      {/* Earnings & Split-Leg Payout Summary */}
      <section aria-label={tx("Earnings summary", "আয়ের সারসংক্ষেপ")} className="stack" style={{ gap: 12 }}>
        <div className="kpi-strip">
          <div className="kpi-cell">
            <span className="kpi-label">{tx("This week", "এই সপ্তাহে")}</span>
            <span className="kpi-value">Tk {weekEarningsBdt}</span>
          </div>
          <div className="kpi-cell">
            <span className="kpi-label">{tx("Total earned", "মোট আয়")}</span>
            <span className="kpi-value">Tk {totalEarningsBdt}</span>
          </div>
          <div className="kpi-cell">
            <span className="kpi-label">{tx("Leg 1 paid", "১ম ধাপ পরিশোধিত")}</span>
            <span className="kpi-value">{me.payout_summary?.leg1_count ?? 0}</span>
          </div>
          <div className="kpi-cell">
            <span className="kpi-label">{tx("Leg 2 paid", "২য় ধাপ পরিশোধিত")}</span>
            <span className="kpi-value">{me.payout_summary?.leg2_count ?? 0}</span>
          </div>
        </div>
      </section>

      {note && <div className="banner emerald" role="status"><b>{note}</b></div>}
      {!activeTrip && error && <div className="banner crimson" role="alert"><b>{error}</b></div>}

      {/* Active Trip Cockpit: flat borderless map sibling, then the obsidian controls anchor */}
      {activeTrip && (
        <section className="stack" aria-labelledby="active-trip">
          <div className="spread">
            <h2 id="active-trip">
              {STATUS_LABEL[activeTrip.status]
                ? tx(STATUS_LABEL[activeTrip.status][0], STATUS_LABEL[activeTrip.status][1])
                : activeTrip.status}
            </h2>
            <span className="pill-badge crimson">{activeTrip.blood_group}</span>
          </div>

          {detail && (
            <>
              <RiderMap
                hospitalLat={Number(detail.lat)}
                hospitalLng={Number(detail.lng)}
                hospitalName={detail.hospital}
                bloodGroup={activeTrip.blood_group}
                riderLat={coords?.lat ?? (detail.rider_lat != null ? Number(detail.rider_lat) : null)}
                riderLng={coords?.lng ?? (detail.rider_lng != null ? Number(detail.rider_lng) : null)}
                donorLat={detail.donor_lat != null ? Number(detail.donor_lat) : null}
                donorLng={detail.donor_lng != null ? Number(detail.donor_lng) : null}
                status={activeTrip.status}
                pickupAt={activeTrip.pickup_at}
                pickupLabel={detail.donor_first_name}
                fareBdt={activeTrip.fare_bdt}
                estKm={activeTrip.est_km}
                estMin={activeTrip.est_min}
              />

              <div className="nav-action-bar" role="group" aria-label={tx("Trip quick actions", "দ্রুত কাজ")}>
                <a
                  href={
                    activeTrip.status === "en_route" &&
                    !activeTrip.pickup_at &&
                    detail.donor_lat != null &&
                    detail.donor_lng != null
                      ? `https://www.google.com/maps/dir/?api=1&destination=${detail.donor_lat},${detail.donor_lng}&travelmode=two-wheeler`
                      : `https://www.google.com/maps/dir/?api=1&destination=${detail.lat},${detail.lng}&travelmode=two-wheeler`
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn red"
                >
                  {tx("Navigate", "ম্যাপ নেভিগেশন")}
                </a>
                {activeTrip.donor_phone && activeTrip.status === "en_route" && !activeTrip.pickup_at && (
                  <a className="btn secondary" href={`tel:${activeTrip.donor_phone}`}>
                    {tx("Call donor", "ডোনারকে কল")}
                  </a>
                )}
                {opsContact?.phone && (
                  <a className="btn secondary" href={`tel:${opsContact.phone}`}>
                    {tx("Call Ops", "অপস-কে কল করুন")}
                  </a>
                )}
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => requestGps(Boolean(activeMissionId))}
                >
                  {tx("Refresh GPS", "জিপিএস রিফ্রেশ")}
                </button>
              </div>
            </>
          )}

          <div className="dark-card">
            <h3>{activeTrip.hospital}</h3>
            <p className="small" style={{ marginTop: 3 }}>{activeTrip.hospital_address}</p>
            {detail && (
              <p className="small" style={{ marginTop: 3 }}>
                {tx("Donor", "ডোনার")}: <strong style={{ color: "#ffffff" }}>{detail.donor_first_name}</strong>
                {detail.pickup_landmark ? ` - ${tx("Landmark", "চিহ্ন")}: ${detail.pickup_landmark}` : ""}
              </p>
            )}
            <div className="row" style={{ gap: 8, marginTop: 12 }}>
              <span className="pill-badge">
                {tx(`${activeTrip.est_km} km, about ${activeTrip.est_min} min`, `${activeTrip.est_km} কিমি, প্রায় ${activeTrip.est_min} মিনিট`)}
              </span>
              <span className="pill-badge">{tx("Leg 1", "১ম ধাপ")}: Tk {activeTrip.fare_bdt}</span>
              <span className="pill-badge">{tx("Leg 2", "২য় ধাপ")}: Tk {activeTrip.fare_bdt}</span>
            </div>

            {error && (
              <div
                style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
                role="alert"
              >
                <span className="pill-badge crimson">{tx("Needs attention", "দৃষ্টি দিন")}</span>
                <p className="small" style={{ marginTop: 8 }}>{error}</p>
              </div>
            )}

            {/* Strictly scoped pre-pickup 1-tap call: disappears once pickup_at is set */}
            {activeTrip.donor_phone && activeTrip.status === "en_route" && !activeTrip.pickup_at && (
              <div
                className="spread"
                style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
              >
                <div>
                  <b style={{ display: "block" }}>{tx("Call donor for pickup", "পিকআপের জন্য ডোনারকে কল")}</b>
                  <span className="small">
                    {tx(
                      "One tap. This number disappears the moment pickup is confirmed.",
                      "এক ট্যাপেই কল। পিকআপ নিশ্চিত হওয়ার সঙ্গে সঙ্গে নম্বরটি আর দেখা যাবে না।",
                    )}
                  </span>
                </div>
                <a className="btn" href={`tel:${activeTrip.donor_phone}`}>{tx("Call donor", "ডোনারকে কল")}</a>
              </div>
            )}

            {/* Mandatory pre-pickup safety checklist (BR033) */}
            {activeTrip.status === "en_route" && !activeTrip.checklist_at && (
              <div
                style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
                className="stack"
              >
                <h3>{tx("Safety checklist", "নিরাপত্তা চেকলিস্ট")}</h3>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={check.helmet}
                    onChange={(e) => updateCheck({ ...check, helmet: e.target.checked })}
                  />
                  <span>{tx("Spare helmet ready in box", "ডোনারের জন্য অতিরিক্ত হেলমেট আছে")}</span>
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={check.phone_charged}
                    onChange={(e) => updateCheck({ ...check, phone_charged: e.target.checked })}
                  />
                  <span>{tx("Phone charged for GPS and route", "ফোন চার্জ আছে, জিপিএস ও রুট চলবে")}</span>
                </label>
                <button
                  className="btn red"
                  type="button"
                  disabled={!check.helmet || !check.phone_charged || busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await post(`/api/rider/trips/${activeTrip.mission_id}/checklist`, check);
                      setNote(tx("Checklist saved. Proceed to donor pickup.", "চেকলিস্ট সংরক্ষিত। ডোনার পিকআপে যান।"));
                      try {
                        window.localStorage.removeItem(`br_rider_checklist_${activeTrip.mission_id}`);
                      } catch {
                        // nothing to clean up
                      }
                      loadRider(coords?.lat, coords?.lng);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {tx("Save checklist", "চেকলিস্ট সংরক্ষণ")}
                </button>
              </div>
            )}

            {/* Code lockout (BR039) */}
            {activeTrip.code_locked_at && (
              <div
                style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
                role="alert"
              >
                <span className="pill-badge crimson">{tx("Code entry locked (BR039)", "কোড এন্ট্রি লক (BR039)")}</span>
                <p className="small" style={{ marginTop: 8 }}>
                  {tx(
                    "Five incorrect attempts locked this trip. Contact BloodRide ops for manual verification.",
                    "পাঁচবার ভুল কোডে এই ট্রিপ লক হয়েছে। হাতে যাচাইয়ের জন্য BloodRide অপস টিমকে জানান।",
                  )}
                </p>
              </div>
            )}

            {/* Pickup code entry: the rider types digits, never sees a code */}
            {activeTrip.status === "en_route" && !activeTrip.pickup_at && !activeTrip.code_locked_at && (
              <div
                style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
                className="stack"
              >
                <h3>{tx("Donor pickup code", "ডোনারের পিকআপ কোড")}</h3>
                <p className="small">
                  {tx(
                    `Ask ${detail?.donor_first_name ?? "the donor"} to read the 4 digits from their screen when you arrive.`,
                    `পৌঁছে ${detail?.donor_first_name ?? "ডোনারকে"} তাঁর স্ক্রিন থেকে ৪টি সংখ্যা বলতে বলুন।`,
                  )}
                  {activeTrip.code_attempts > 0
                    ? ` (${activeTrip.code_attempts}/5 ${tx("attempts used", "চেষ্টা ব্যবহৃত")})`
                    : ""}
                </p>
                <div className="row" style={{ alignItems: "center" }}>
                  <PinPad
                    length={4}
                    dark
                    ariaLabel={tx("Donor 4-digit pickup code", "ডোনারের ৪ সংখ্যার পিকআপ কোড")}
                    value={pinEntry}
                    onChange={setPinEntry}
                    disabled={busy}
                  />
                  <button
                    className="btn red lg"
                    type="button"
                    disabled={pinEntry.length !== 4 || busy}
                    onClick={() => submitCode(activeTrip.mission_id, "pickup")}
                  >
                    {tx("Confirm pickup", "পিকআপ নিশ্চিত করুন")}
                  </button>
                </div>
              </div>
            )}

            {activeTrip.status === "en_route" && activeTrip.pickup_at && (
              <div
                style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
                role="status"
              >
                <span className="pill-badge emerald">{tx("Picked up", "পিকআপ সম্পন্ন")}</span>
                <p className="small" style={{ marginTop: 8 }}>
                  {tx(
                    `Take ${detail?.donor_first_name ?? "the donor"} safely to the blood bank counter at ${activeTrip.hospital}.`,
                    `${detail?.donor_first_name ?? "ডোনারকে"} নিরাপদে ${activeTrip.hospital}-এর ব্লাড ব্যাংক কাউন্টারে নিয়ে যান।`,
                  )}
                </p>
              </div>
            )}

            {/* Mandatory 20-minute donor rest lock (BR030) */}
            {activeTrip.status === "resting" && (
              <div
                style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
                className="stack"
              >
                <div className="spread">
                  <div>
                    <h3>
                      {restSecondsLeft > 0
                        ? tx("Donor resting (BR030)", "ডোনারের বিশ্রাম চলছে (BR030)")
                        : tx("Rest period complete", "বিশ্রাম শেষ")}
                    </h3>
                    <p className="small">
                      {restSecondsLeft > 0
                        ? tx(
                            "Wait until the 20-minute rest timer finishes before unlocking the return ride.",
                            "২০ মিনিটের বিশ্রাম শেষ না হওয়া পর্যন্ত ফেরার রাইড খোলা যাবে না।",
                          )
                        : tx("You can unlock the return ride now.", "এখন ফেরার রাইড খুলে দিতে পারেন।")}
                    </p>
                  </div>
                  <span
                    className="code-readout tabular"
                    style={{ background: "#ffffff", color: "var(--ink)", fontSize: "2rem", letterSpacing: "0.06em" }}
                  >
                    {formatCountdown(restSecondsLeft)}
                  </span>
                </div>
                <button
                  className="btn red lg block"
                  type="button"
                  disabled={restSecondsLeft > 0 || busy}
                  onClick={async () => {
                    setError("");
                    setNote("");
                    setBusy(true);
                    try {
                      const r = await post<{ fare_bdt: number }>(`/api/rider/trips/${activeTrip.mission_id}/return`);
                      setNote(tx(`Return ride unlocked. Leg 2 fare Tk ${r.fare_bdt}.`, `ফেরার রাইড চালু। ২য় ধাপের ভাড়া Tk ${r.fare_bdt}।`));
                      loadRider(coords?.lat, coords?.lng);
                    } catch (err) {
                      setError(errorText(err, lang));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {restSecondsLeft > 0
                    ? tx(`Locked (${formatCountdown(restSecondsLeft)})`, `লক (${formatCountdown(restSecondsLeft)})`)
                    : tx("Unlock return ride", "ফেরার রাইড খুলুন")}
                </button>
              </div>
            )}

            {/* Drop-off code entry: the rider types digits, never sees a code */}
            {activeTrip.status === "returning" && !activeTrip.code_locked_at && (
              <div
                style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
                className="stack"
              >
                <h3>{tx("Donor drop-off code", "ডোনারের ড্রপ-অফ কোড")}</h3>
                <p className="small">
                  {tx(
                    `Ask ${detail?.donor_first_name ?? "the donor"} to read the 4 digits once you reach the drop-off point.`,
                    `ড্রপ-অফের জায়গায় পৌঁছে ${detail?.donor_first_name ?? "ডোনারকে"} ৪টি সংখ্যা বলতে বলুন।`,
                  )}
                  {activeTrip.code_attempts > 0
                    ? ` (${activeTrip.code_attempts}/5 ${tx("attempts used", "চেষ্টা ব্যবহৃত")})`
                    : ""}
                </p>
                <div className="row" style={{ alignItems: "center" }}>
                  <PinPad
                    length={4}
                    dark
                    ariaLabel={tx("Donor 4-digit drop-off code", "ডোনারের ৪ সংখ্যার ড্রপ-অফ কোড")}
                    value={pinEntry}
                    onChange={setPinEntry}
                    disabled={busy}
                  />
                  <button
                    className="btn red lg"
                    type="button"
                    disabled={pinEntry.length !== 4 || busy}
                    onClick={() => submitCode(activeTrip.mission_id, "drop-off")}
                  >
                    {tx("Confirm drop-off", "ড্রপ-অফ নিশ্চিত করুন")}
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Open Trips Queue (Zero Donor PII before accepting) */}
      <section className="stack" style={{ marginTop: 8 }}>
        <h2>{tx("Trips near you", "আপনার কাছের ট্রিপ")}</h2>
        {(!trips || trips.open.length === 0) && (
          <p className="small" role="status">
            {me.on_duty
              ? tx("Nothing waiting right now. Keep this screen open for new dispatches.", "এখন কোনো ট্রিপ অপেক্ষায় নেই। নতুন ডিসপ্যাচের জন্য এই স্ক্রিন খোলা রাখুন।")
              : tx("Go on duty above to accept nearby trips.", "কাছের ট্রিপ নিতে উপরে ডিউটিতে যান।")}
          </p>
        )}
        {trips?.open.map((t) => (
          <article className="card stack" key={t.mission_id}>
            <div className="spread">
              <div>
                <b style={{ fontSize: "1.1rem" }}>{t.area || tx("Dhaka area", "ঢাকা এলাকা")}</b>
                <span className="small tabular" style={{ display: "block" }}>
                  {t.pickup_distance_km ? tx(`${t.pickup_distance_km} km to pickup - `, `পিকআপ ${t.pickup_distance_km} কিমি - `) : ""}
                  {tx(`${t.distance_km} km to hospital`, `হাসপাতাল ${t.distance_km} কিমি`)}
                </span>
              </div>
              <span className="pill-badge crimson">{t.blood_group}</span>
            </div>
            <p className="small tabular">
              {t.hospital} - {tx(`about ${t.est_min} min (${t.est_km} km)`, `প্রায় ${t.est_min} মিনিট (${t.est_km} কিমি)`)}
            </p>
            <div className="row" style={{ gap: 8 }}>
              <span className="stock-chip">{tx("Leg 1", "১ম ধাপ")}: Tk {t.fare_bdt}</span>
              <span className="stock-chip">{tx("Leg 2", "২য় ধাপ")}: Tk {t.fare_bdt}</span>
              <span className="stock-chip available">{tx("Total", "মোট")}: Tk {t.fare_bdt * 2}</span>
            </div>
            <button
              className="btn red lg block"
              type="button"
              disabled={!me.on_duty || busy}
              onClick={() => acceptTrip(t.mission_id)}
            >
              {acceptingId === t.mission_id
                ? tx("Taking trip...", "ট্রিপ নেওয়া হচ্ছে...")
                : tx("Take this trip", "ট্রিপটি নিন")}
            </button>
          </article>
        ))}
      </section>

      {/* Recent Split-Leg Payout Ledger */}
      {payouts && payouts.entries.length > 0 && (
        <section className="card stack">
          <h2>{tx("Recent payouts", "সাম্প্রতিক পেমেন্ট")}</h2>
          <ul className="divider-list">
            {payouts.entries.slice(0, 8).map((entry) => (
              <li key={entry.entry_id} className="spread">
                <span>
                  <b>{tx("Leg", "ধাপ")} {entry.leg_no} - {entry.hospital}</b>
                  <span className="small tabular" style={{ display: "block" }}>
                    {entry.blood_group} - {tx(`Mission #${entry.mission_id}`, `মিশন #${entry.mission_id}`)} - {when(entry.created_at, lang)}
                  </span>
                </span>
                <span className="pill-badge emerald tabular">+Tk {entry.amount_bdt}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <AccountSecurity headingLevel="h2" collapsible />
    </main>
  );
}
