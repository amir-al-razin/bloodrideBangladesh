"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import SignIn from "@/components/sign-in";
import AccountSecurity from "@/components/account-security";
import LoadingCards from "@/components/loading";
import { ApiError, get, getMe, post, when } from "@/lib/api";
import { enumLabel, errorText, useLang } from "@/lib/i18n";
import ActiveTripCockpit, { type ActiveTripDetail, type ActiveTripSummary } from "./active-trip";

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
  // Kept apart from `error`: the reload that follows a refused action must not wipe why it was refused.
  const [loadError, setLoadError] = useState("");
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
        setLoadError("");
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
      .catch((e) => setLoadError(errorText(e, lang)));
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
    get<{ contacts: { name?: string | null; phone?: string | null }[] }>("/api/rider/ops-contact")
      .then((r) => setOpsContact(r.contacts[0] ?? null))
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

  const pickedUpRef = useRef(false);
  useEffect(() => {
    pickedUpRef.current = Boolean(trips?.active[0]?.pickup_at);
  }, [trips]);

  // Real-time SSE listener so donor cancellation or hospital counter updates reflect immediately.
  useEffect(() => {
    if (!activeMissionId) return;
    const es = new EventSource(`/api/rider/trips/${activeMissionId}/events`);
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as { status?: string };
        // A trip cancelled after pickup is a "Not today" at the counter: the donor still needs a ride home.
        if (msg.status === "cancelled" && !pickedUpRef.current) {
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
          : tx("Drop-off confirmed. Mission complete and your pay for the ride home is recorded.", "ড্রপ-অফ নিশ্চিত। মিশন সম্পন্ন, দ্বিতীয় ধাপের পেমেন্ট নথিভুক্ত হয়েছে।")
      );
      loadRider(coords?.lat, coords?.lng);
    } catch (err) {
      if (err instanceof ApiError && err.code === "code_locked") {
        setError(
          tx(
            "Code entry locked after 5 failed attempts. Please contact BloodRide ops immediately.",
            "৫ বার ভুল কোডে এন্ট্রি লক হয়েছে। সঙ্গে সঙ্গে BloodRide অপস টিমকে জানান।",
          ),
        );
      } else if (err instanceof ApiError && err.code === "rider_too_far") {
        setError(
          tx(
            `${errorText(err, lang)} (Get within 300 m for pickup, 350 m for drop-off, with GPS on.)`,
            `${errorText(err, lang)} (পিকআপে ৩০০ মিটার, ড্রপ-অফে ৩৫০ মিটারের মধ্যে যান এবং জিপিএস চালু রাখুন।)`,
          ),
        );
      } else {
        setError(errorText(err, lang));
      }
      setPinEntry("");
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
                "Without GPS, pickup distances cannot sort, live route sharing pauses, and the 300 m pickup / 350 m drop-off code checks cannot confirm you are at the right door.",
                "জিপিএস ছাড়া পিকআপের দূরত্ব সাজানো যাবে না, লাইভ রুট বন্ধ থাকবে, আর পিকআপে ৩০০ মিটার / ড্রপ-অফে ৩৫০ মিটারের কোড যাচাইয়ে সঠিক দরজায় আছেন কিনা নিশ্চিত করা যাবে না।",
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
            <span className="kpi-label">{tx("Rides there paid", "যাওয়ার ভাড়া পেয়েছেন")}</span>
            <span className="kpi-value">{me.payout_summary?.leg1_count ?? 0}</span>
          </div>
          <div className="kpi-cell">
            <span className="kpi-label">{tx("Rides home paid", "ফেরার ভাড়া পেয়েছেন")}</span>
            <span className="kpi-value">{me.payout_summary?.leg2_count ?? 0}</span>
          </div>
        </div>
      </section>

      {note && <div className="banner emerald" role="status"><b>{note}</b></div>}
      {(loadError || (!activeTrip && error)) && (
        <div className="banner crimson" role="alert"><b>{loadError || error}</b></div>
      )}

      {/* Active Trip Cockpit: flat borderless map sibling, then the obsidian controls anchor */}
      {activeTrip && (
        <ActiveTripCockpit
          activeTrip={activeTrip}
          detail={detail}
          coords={coords}
          opsContact={opsContact}
          busy={busy}
          setBusy={setBusy}
          error={error}
          setError={setError}
          setNote={setNote}
          pinEntry={pinEntry}
          setPinEntry={setPinEntry}
          check={check}
          updateCheck={updateCheck}
          restSecondsLeft={restSecondsLeft}
          onSubmitCode={submitCode}
          onRefreshGps={requestGps}
          onReload={loadRider}
        />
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
              <span className="stock-chip">{tx("Ride there", "যাওয়া")}: Tk {t.fare_bdt}</span>
              <span className="stock-chip">{tx("Ride home", "ফেরা")}: Tk {t.fare_bdt}</span>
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
                  <b>{entry.leg_no === 1 ? tx("Ride there", "যাওয়া") : tx("Ride home", "ফেরা")} - {entry.hospital}</b>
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
