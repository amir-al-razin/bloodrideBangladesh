"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useRef } from "react";
import { ApiError, formatCountdown, get, post, when } from "@/lib/api";
import { componentLabelLang, enumLabel, errorText, requestModeLabelLang, useLang } from "@/lib/i18n";
import HealthCheck from "./health-check";
import Thread from "./thread";

type AlertData = {
  request_id: number;
  donor: string;
  distance_km: string;
  round_no: number;
  response: string;
  seen_at: string | null;
  blood_group: string;
  bags_needed: number;
  urgency: string;
  needed_by: string;
  request_status: string;
  component?: string | null;
  request_mode?: string | null;
  source_circle?: string | null;
  hospital: string;
  address: string;
  lat: number;
  lng: number;
  bags_filled: number;
  mission_id: number | null;
  mission_status: string | null;
  travel_mode: string | null;
  pickup_code: string | null;
  dropoff_code: string | null;
  arrival_code: string | null;
  pickup_at: string | null;
  donated_at: string | null;
  rest_minutes: number | null;
  rest_minutes_left: number | null;
  return_eligible?: boolean;
  car_booked_at: string | null;
  voucher_approved_at: string | null;
  voucher_max_bdt: number | null;
  return_fare: number | null;
  rider_card: string | null;
};

const URGENCY: Record<string, [string, string]> = {
  emergency: ["Emergency", "জরুরি"],
  urgent: ["Urgent, today", "আজই দরকার"],
  scheduled: ["Scheduled", "নির্ধারিত"],
};

const COMPONENT_ALIAS: Record<string, string> = {
  packed_rbc: "rcc",
  platelets: "plt_conc",
};

// [English, Bangla, tone]
const MISSION_BADGE: Record<string, [string, string, string]> = {
  reserved: ["Reserved", "সংরক্ষিত", "cobalt"],
  en_route: ["Rider en route", "রাইডার আসছেন", "cobalt"],
  at_hospital: ["At the counter", "কাউন্টারে", "ochre"],
  donated: ["Donation recorded", "রক্তদান নথিভুক্ত", "emerald"],
  resting: ["Resting 20 min", "২০ মিনিট বিশ্রাম", "emerald"],
  returning: ["Return ride", "ফেরার রাইড", "cobalt"],
  completed: ["Completed", "সম্পন্ন", "emerald"],
  cancelled: ["Cancelled", "বাতিল", ""],
  failed_screening: ["Not today", "আজ নয়", ""],
};

export default function AlertView() {
  const { requestId } = useParams<{ requestId: string }>();
  const router = useRouter();
  const { lang, tx } = useLang();
  const [a, setA] = useState<AlertData | null>(null);
  const [needsRide, setNeedsRide] = useState<boolean>(false);
  const [pickupConsent, setPickupConsent] = useState<boolean>(true);
  const [readyWeight, setReadyWeight] = useState(false);
  const [readyAntibiotics, setReadyAntibiotics] = useState(false);
  const [readyWell, setReadyWell] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ kind: string; message: string } | null>(null);
  const [error, setError] = useState("");
  const [nowMs, setNowMs] = useState<number>(0);
  // The ride default is applied once per alert: switching language refetches, and must not undo a choice.
  const rideDefaulted = useRef("");

  const loadAlert = useCallback(() => {
    get<AlertData>(`/api/alerts/${requestId}`)
      .then((d) => {
        setA(d);
        setNowMs(Date.now());
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) router.replace(`/donor?next=/alert/${requestId}`);
        else setError(errorText(e, lang));
      });
  }, [requestId, router, lang]);

  useEffect(() => {
    get<AlertData>(`/api/alerts/${requestId}`)
      .then((d) => {
        setA(d);
        setNowMs(Date.now());
        if (rideDefaulted.current !== requestId) {
          rideDefaulted.current = requestId;
          setNeedsRide(Number(d.distance_km) > 3);
        }
        post(`/api/alerts/${requestId}/seen`).catch(() => {});
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) router.replace(`/donor?next=/alert/${requestId}`);
        else setError(errorText(e, lang));
      });
  }, [requestId, router, lang]);

  // "Not today" at the counter marks the alert declined, but an escorted donor is still on a trip:
  // they need the return ride and the drop-off code their rider asks for.
  const goingHome = Boolean(
    a && a.response === "declined" && (a.return_eligible || a.mission_status === "returning"),
  );
  const onTrip = Boolean(a && (a.response === "accepted" || goingHome));

  // Poll while active mission is underway so code states & status advance live.
  useEffect(() => {
    if (!a || !onTrip) return;
    if (a.mission_status === "completed" || (a.mission_status === "cancelled" && !a.return_eligible)) return;
    const timer = setInterval(loadAlert, 10_000);
    return () => clearInterval(timer);
  }, [a, onTrip, loadAlert]);

  // Live 1-second countdown during mandatory 20-minute post-donation rest.
  useEffect(() => {
    if (!a || a.mission_status !== "resting") return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [a]);

  const restSecondsLeft = (() => {
    if (!a || a.mission_status !== "resting") return 0;
    if (nowMs > 0 && a.donated_at && a.rest_minutes) {
      const endMs = new Date(a.donated_at.replace(" ", "T")).getTime() + a.rest_minutes * 60_000;
      return Math.max(0, Math.round((endMs - nowMs) / 1000));
    }
    return Math.max(0, (a.rest_minutes_left ?? 0) * 60);
  })();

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
      setResult({
        kind: res.result,
        message:
          res.result === "accepted"
            ? needsRide
              ? tx(
                  "Thank you, you are reserved. Stay where you are: a rider will come to you.",
                  "ধন্যবাদ, আপনি সংরক্ষিত। যেখানে আছেন সেখানেই থাকুন: রাইডার আপনার কাছে আসবেন।",
                )
              : tx(
                "Thank you, you are reserved for this request. Please head to the hospital.",
                "ধন্যবাদ, এই অনুরোধের জন্য আপনি সংরক্ষিত হয়েছেন। হাসপাতালের দিকে রওনা দিন।",
              )
            : res.result === "backup"
              ? tx(
                  "This request is already filled, so you are on the backup list and we will alert you if needed.",
                  "এই অনুরোধটি ইতিমধ্যে পূরণ হয়েছে, তাই আপনি ব্যাকআপ তালিকায় আছেন। প্রয়োজন হলে আমরা জানাব।",
                )
              : res.result === "declined"
                ? tx("Thanks for letting us know.", "জানানোর জন্য ধন্যবাদ।")
                : res.message,
      });
      loadAlert();
    } catch (e) {
      setError(errorText(e, lang));
    } finally {
      setBusy(false);
    }
  }

  async function sharePinNow() {
    setBusy(true);
    setError("");
    try {
      if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
        throw new Error(tx("Location is not available on this device.", "এই ডিভাইসে লোকেশন পাওয়া যাচ্ছে না।"));
      }
      const coords = await new Promise<{ lat: number; lng: number }>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
          () => reject(new Error(tx(
            "Location permission denied. Your saved landmark will help the rider find you.",
            "লোকেশনের অনুমতি দেওয়া হয়নি। আপনার সংরক্ষিত ল্যান্ডমার্ক রাইডারকে খুঁজে পেতে সাহায্য করবে।",
          ))),
          { enableHighAccuracy: true, timeout: 8000 }
        );
      });
      await post(`/api/alerts/${requestId}/share-location`, coords);
      setResult({
        kind: "accepted",
        message: tx(
          "Pickup pin shared with your rider. It hides automatically after pickup.",
          "পিকআপ পিন আপনার রাইডারের সঙ্গে শেয়ার হয়েছে। পিকআপের পর এটি নিজেই লুকিয়ে যাবে।",
        ),
      });
    } catch (e) {
      setError(errorText(e, lang));
    } finally {
      setBusy(false);
    }
  }

  async function cancelTrip() {
    setBusy(true);
    setError("");
    try {
      const res = await post<{ cancelled: boolean; promoted: boolean; message: string }>(
        `/api/alerts/${requestId}/cancel`,
      );
      setResult({
        kind: "declined",
        message: res.promoted
          ? tx("Cancelled. A backup donor has been moved up.", "বাতিল হয়েছে। একজন ব্যাকআপ ডোনারকে এগিয়ে আনা হয়েছে।")
          : tx("Cancelled. Search reopened.", "বাতিল হয়েছে। আবার ডোনার খোঁজা শুরু হয়েছে।"),
      });
      loadAlert();
    } catch (e) {
      setError(errorText(e, lang));
    } finally {
      setBusy(false);
    }
  }

  if (error && !a) {
    return (
      <div className="stack">
        <h1>{tx("Request not found", "অনুরোধটি পাওয়া যায়নি")}</h1>
        <p className="error" role="alert">{error}</p>
        <Link className="btn" href="/donor">{tx("All my requests", "আমার সব অনুরোধ")}</Link>
      </div>
    );
  }
  if (!a) {
    return (
      <div className="stack" role="status" aria-live="polite" style={{ marginTop: 24, minHeight: "56vh" }}>
        <span className="sr-only">{tx("Loading the request", "অনুরোধটি লোড হচ্ছে")}</span>
        <div className="skeleton" style={{ height: 132 }} aria-hidden="true" />
        <div className="skeleton" style={{ height: 96 }} aria-hidden="true" />
        <div className="skeleton" style={{ height: 260 }} aria-hidden="true" />
      </div>
    );
  }

  const closed = !["open", "searching"].includes(a.request_status) && a.response === "pending";
  const full = a.bags_filled >= a.bags_needed;
  const readinessConfirmed = readyWeight && readyAntibiotics && readyWell;
  const maps =
    a.lat != null && a.lng != null
      ? `https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lng}`
      : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${a.hospital}, Dhaka`)}`;

  const showPickupCode = Boolean(a.pickup_code && a.mission_status === "en_route" && !a.pickup_at);
  const showArrivalCode = Boolean(
    a.arrival_code &&
    ["reserved", "en_route", "at_hospital"].includes(a.mission_status ?? "")
  );
  const showDropoffCode = Boolean(a.dropoff_code && a.mission_status === "returning");

  return (
    <div className={`stack${a.response === "pending" && !closed ? " has-bottom-bar" : ""}`}>
      {/* Header & Provenance */}
      <div className="row" style={{ alignItems: "center" }}>
        <div className="group-badge">{a.blood_group}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 style={{ fontSize: "clamp(1.75rem, 4.8vw, 2.4rem)" }}>{a.hospital}</h1>
          <p className="muted tabular" style={{ fontWeight: 600, marginTop: 4 }}>
            {a.address} - {tx(`${a.distance_km} km from you`, `আপনার থেকে ${a.distance_km} কিমি`)}
          </p>
        </div>
      </div>

      {/* Component, Mode, Urgency, and Provenance Badges */}
      <div className="row" style={{ gap: 8 }}>
        <span className={`pill-badge ${a.urgency === "emergency" ? "crimson" : a.urgency === "urgent" ? "ochre" : ""}`}>
          {URGENCY[a.urgency] ? tx(URGENCY[a.urgency][0], URGENCY[a.urgency][1]) : a.urgency}
        </span>
        <span className="pill-badge ink">{componentLabelLang(a.component ? (COMPONENT_ALIAS[a.component.toLowerCase()] ?? a.component.toLowerCase()) : null, lang)}</span>
        <span className="pill-badge">{requestModeLabelLang(a.request_mode, lang)}</span>
        {a.source_circle && (
          <span className="pill-badge emerald">
            {tx(`From your ${a.source_circle} community`, `আপনার ${a.source_circle} কমিউনিটি থেকে`)}
          </span>
        )}
      </div>

      {/* Request Summary */}
      <dl className="card facts" style={{ marginTop: 4 }}>
        <dt>{tx("Needed by", "কখন প্রয়োজন")}</dt><dd className="tabular">{when(a.needed_by, lang)}</dd>
        <dt>{tx("Component", "উপাদান")}</dt><dd>{componentLabelLang(a.component ? (COMPONENT_ALIAS[a.component.toLowerCase()] ?? a.component.toLowerCase()) : null, lang)}</dd>
        <dt>{tx("Request mode", "ধরন")}</dt><dd>{requestModeLabelLang(a.request_mode, lang)}</dd>
        <dt>{tx("Bags", "ব্যাগ")}</dt>
        <dd className="tabular">
          {tx(`${a.bags_filled} of ${a.bags_needed} found`, `${a.bags_needed}টির মধ্যে ${a.bags_filled}টি পাওয়া গেছে`)}
        </dd>
        <dt>{tx("Verified by", "যাচাইকারী")}</dt><dd>{tx("Hospital blood bank staff", "হাসপাতালের ব্লাড ব্যাংক স্টাফ")}</dd>
      </dl>

      {result && (
        /* The buttons that set this sit far below it on a phone, so bring the answer into view. */
        <div ref={(el) => el?.scrollIntoView({ block: "center" })} className={`banner ${result.kind === "accepted" ? "emerald" : result.kind === "backup" ? "ochre" : ""}`} role="status">
          <b>{result.message}</b>
        </div>
      )}

      {/* Backup Promotion Notice */}
      {a.response === "backup" && !result && (
        <div className="banner ochre" role="status">
          <span>
            <b>{tx("You are on the backup list", "আপনি ব্যাকআপ তালিকায় আছেন")}</b>
            <span className="small" style={{ display: "block" }}>
              {tx(
                "If a primary donor cancels or cannot donate today, you will be promoted automatically and notified right away.",
                "প্রধান কোনো রক্তদাতা বাতিল করলে বা আজ না আসতে পারলে আপনাকে স্বয়ংক্রিয়ভাবে সামনে আনা হবে এবং সঙ্গে সঙ্গে জানানো হবে।",
              )}
            </span>
          </span>
        </div>
      )}

      {/* Pending Response Flow */}
      {a.response === "pending" && !closed && (
        <section className="card stack" aria-labelledby="answer-request">
          <h2 id="answer-request">{tx("Can you donate?", "আপনি রক্ত দিতে পারবেন?")}</h2>
          <p className="small">
            {full
              ? tx(
                  "Enough donors have said yes. You can still join the backup list in case someone cannot make it.",
                  "প্রয়োজনীয় সংখ্যক রক্তদাতা রাজি হয়েছেন। কেউ না আসতে পারলে আপনি ব্যাকআপ তালিকায় যোগ দিতে পারেন।",
                )
              : tx("The first donor to confirm is reserved for this patient.", "প্রথম যে রক্তদাতা নিশ্চিত করবেন, তিনি এই রোগীর জন্য সংরক্ষিত থাকবেন।")}
          </p>

          <HealthCheck requestId={a.request_id} onReady={() => setBusy(false)} />

          <div className="form-section">
            <h3>{tx("Before you accept", "রাজি হওয়ার আগে")}</h3>
            <p>{tx("Three checks that decide whether today is safe for you. A doctor still decides at the counter.", "আজ আপনার জন্য নিরাপদ কিনা তা ঠিক করে এই তিনটি যাচাই। চূড়ান্ত সিদ্ধান্ত কাউন্টারে ডাক্তারই নেবেন।")}</p>
          </div>
          <div className="stack" style={{ gap: 4 }}>
            <label className="check">
              <input type="checkbox" checked={readyWeight} onChange={(e) => setReadyWeight(e.target.checked)} />
              <span>{tx("My weight is 50 kg or more", "আমার ওজন কমপক্ষে ৫০ কেজি")}</span>
            </label>
            <label className="check">
              <input type="checkbox" checked={readyAntibiotics} onChange={(e) => setReadyAntibiotics(e.target.checked)} />
              <span>{tx("No antibiotics in the last 14 days", "গত ১৪ দিনে অ্যান্টিবায়োটিক নিইনি")}</span>
            </label>
            <label className="check">
              <input type="checkbox" checked={readyWell} onChange={(e) => setReadyWell(e.target.checked)} />
              <span>{tx("I am feeling well and rested today", "আজ আমি সুস্থ ও বিশ্রাম নিয়েছি")}</span>
            </label>
          </div>

          <div className="field" style={{ marginTop: 0 }}>
            <span>{tx(`How will you travel to ${a.hospital}?`, `${a.hospital}-এ কীভাবে যাবেন?`)}</span>
            <div className="seg-track" role="radiogroup" aria-label={tx("Travel mode", "যাতায়াতের ধরন")}>
              <button
                type="button"
                role="radio"
                aria-checked={needsRide}
                className={needsRide ? "seg-opt on" : "seg-opt"}
                onClick={() => setNeedsRide(true)}
              >
                {tx("Escorted two-way bike ride", "বাইক রাইড চাই")}
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={!needsRide}
                className={!needsRide ? "seg-opt on" : "seg-opt"}
                onClick={() => setNeedsRide(false)}
              >
                {tx("Self travel", "নিজে হাসপাতালে যাব")}
              </button>
            </div>
            <span className="hint">
              {needsRide
                ? tx("A vetted rider collects you, stays with you, and takes you home. You pay nothing.", "যাচাই করা রাইডার আপনাকে নিয়ে যাবেন, সঙ্গে থাকবেন, আবার বাসায় পৌঁছে দেবেন। আপনার কোনো খরচ নেই।")
                : tx(
                    `Walk, CNG or your own ride. Inside ${Number(a.distance_km) <= 3 ? "3 km" : "your travel limit"} this is often fastest.`,
                    `হেঁটে, সিএনজিতে বা নিজের যানবাহনে। ${Number(a.distance_km) <= 3 ? "৩ কিমি" : "আপনার দূরত্বসীমার"} ভেতরে এটাই সাধারণত দ্রুততম।`,
                  )}
            </span>
          </div>

          {needsRide && (
            <label className="check">
              <input type="checkbox" checked={pickupConsent} onChange={(e) => setPickupConsent(e.target.checked)} />
              <span className="small">{tx("Share my pickup pin with the assigned rider (hidden automatically after pickup)", "নির্ধারিত রাইডারের সঙ্গে আমার পিকআপ পিন শেয়ার করুন (পিকআপের পর নিজেই লুকাবে)")}</span>
            </label>
          )}

          {/*
            The bar is fixed to the bottom of a phone. The reason the primary button is disabled used
            to sit 459px below the fold in normal flow (audit 10C P2-2), so the hint now lives inside
            the bar and the button points at it with aria-describedby.
          */}
          <div className="mobile-bottom-bar">
            {!readinessConfirmed && (
              <span id="readiness-hint" className="small" style={{ flexBasis: "100%" }}>
                {tx(
                  "Tick all three checks above to enable confirming.",
                  "নিশ্চিত করার জন্য আগে উপরের তিনটি ঘরে টিক দিন।",
                )}
              </span>
            )}
            <button
              className="btn red lg"
              type="button"
              disabled={busy || !readinessConfirmed}
              aria-describedby={!readinessConfirmed ? "readiness-hint" : undefined}
              onClick={() => answer(true)}
            >
              {full ? tx("Join the backup list", "ব্যাকআপ তালিকায় যোগ দিন") : tx("I can donate", "আমি রক্ত দিতে পারব")}
            </button>
            <button className="btn secondary" type="button" disabled={busy} onClick={() => answer(false)}>
              {tx("Not this time", "এখন সম্ভব নয়")}
            </button>
          </div>
          <p className="small">{tx("Blood is always free. Never accept money from anyone.", "রক্ত সবসময় বিনামূল্যে। কারও কাছ থেকে টাকা নেবেন না।")}</p>
        </section>
      )}

      {/* Accepted Mission Cockpit: obsidian anchor carrying the donor-only handover codes */}
      {onTrip && (
        <section className="stack" aria-labelledby="mission-state">
          <div className="spread">
            <h2 id="mission-state">
              {a.mission_status === "reserved"
                ? (a.travel_mode === "self"
                    ? tx("Reserved - head to the blood bank counter", "সংরক্ষিত - ব্লাড ব্যাংক কাউন্টারে যান")
                    : tx("Finding a vetted rider for you", "আপনার জন্য যাচাই করা রাইডার খোঁজা হচ্ছে"))
                : a.mission_status === "en_route"
                ? (a.pickup_at
                    ? tx("Heading to the blood bank", "ব্লাড ব্যাংকের দিকে যাচ্ছেন")
                    : tx("A rider is on the way to you", "রাইডার আপনার দিকে আসছেন"))
                : a.mission_status === "at_hospital"
                ? tx("You are at the blood bank", "আপনি ব্লাড ব্যাংকে আছেন")
                : a.mission_status === "resting"
                ? tx("Resting before your ride home", "বাসায় ফেরার আগে বিশ্রাম")
                : a.mission_status === "returning"
                ? tx("On the way home", "বাসার পথে")
                : a.mission_status === "completed"
                ? tx("Mission completed. Thank you.", "মিশন সম্পন্ন। ধন্যবাদ।")
                : a.mission_status === "cancelled" || a.mission_status === "failed_screening"
                ? tx("No donation today. Thank you for coming.", "আজ রক্তদান হয়নি। আসার জন্য ধন্যবাদ।")
                : tx("Reserved. Thank you.", "সংরক্ষিত। ধন্যবাদ।")}
            </h2>
            {a.mission_status && (
              <span className={`pill-badge ${(MISSION_BADGE[a.mission_status] ?? ["", "", ""])[2]}`}>
                {(() => {
                  const badge = MISSION_BADGE[a.mission_status];
                  return badge ? tx(badge[0], badge[1]) : enumLabel("mission", a.mission_status, lang);
                })()}
              </span>
            )}
          </div>

          {a.mission_status === "reserved" && a.travel_mode !== "self" && (
            <p className="small">
              {tx(
                "Stay where you are. When a rider takes your ride, their name and your 4-digit pickup code appear here.",
                "যেখানে আছেন সেখানেই থাকুন। কোনো রাইডার রাইডটি নিলে তাঁর নাম ও আপনার ৪ সংখ্যার পিকআপ কোড এখানে দেখা যাবে।",
              )}
            </p>
          )}

          {a.rider_card && (
            <p className="small">{tx("Your rider", "আপনার রাইডার")}: <strong>{a.rider_card}</strong></p>
          )}

          {(a.voucher_approved_at || (a.car_booked_at && !a.voucher_approved_at)) && (
            <div className="row" role="status">
              <span className={`pill-badge ${a.voucher_approved_at ? "emerald" : "cobalt"}`}>
                {a.voucher_approved_at
                  ? tx("CNG / car voucher approved", "সিএনজি / কার ভাউচার অনুমোদিত")
                  : tx("Car booked by ops", "অপস গাড়ি বুক করেছে")}
              </span>
              <span className="small tabular">
                {a.voucher_approved_at
                  ? tx(
                      `Up to Tk ${a.voucher_max_bdt ?? 0}. Keep the receipt for instant reimbursement.`,
                      `সর্বোচ্চ Tk ${a.voucher_max_bdt ?? 0}। রসিদ রাখুন, সঙ্গে সঙ্গে ফেরত পাবেন।`,
                    )
                  : tx("No rider was free within 5 minutes, so ops booked and paid for a car.", "৫ মিনিটে কোনো রাইডার পাওয়া যায়নি, তাই অপস গাড়ি বুক করে ভাড়া দিয়েছে।")}
              </span>
            </div>
          )}

          {(showPickupCode || showArrivalCode || showDropoffCode || a.mission_status === "resting") && (
            <div className="dark-card">
              {showPickupCode && (
                <div className="spread" style={{ paddingTop: 0 }}>
                  <div>
                    <h3>{tx("Pickup code (donor only)", "পিকআপ কোড (শুধু ডোনারের জন্য)")}</h3>
                    <p className="small">
                      {tx(
                        "Read these 4 digits out loud, face to face, only when your vetted rider arrives with a spare helmet.",
                        "যাচাই করা রাইডার অতিরিক্ত হেলমেট নিয়ে আপনার কাছে এলে মুখোমুখি থেকে এই ৪টি সংখ্যা বলুন।",
                      )}
                    </p>
                  </div>
                  <span className="code-readout tabular" style={{ background: "#ffffff", color: "var(--ink)" }}>{a.pickup_code}</span>
                </div>
              )}

              {showArrivalCode && (
                <div
                  className="spread"
                  style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
                >
                  <div>
                    <h3>{tx("Counter arrival code", "কাউন্টার কোড")}</h3>
                    <p className="small">{tx("Show these 4 digits to the hospital blood bank staff at the counter.", "কাউন্টারে হাসপাতালের ব্লাড ব্যাংক স্টাফকে এই ৪টি সংখ্যা দেখান।")}</p>
                  </div>
                  <span className="code-readout tabular" style={{ background: "#ffffff", color: "var(--ink)" }}>{a.arrival_code}</span>
                </div>
              )}

              {showDropoffCode && (
                <div
                  className="spread"
                  style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
                >
                  <div>
                    <h3>{tx("Drop-off code (donor only)", "ড্রপ-অফ কোড (শুধু ডোনারের জন্য)")}</h3>
                    <p className="small">{tx("Read these 4 digits once you are safely back home to close the return ride.", "নিরাপদে বাসায় পৌঁছে এই ৪টি সংখ্যা বলুন, তাতে ফেরার রাইডটি শেষ হবে।")}</p>
                  </div>
                  <span className="code-readout tabular" style={{ background: "#ffffff", color: "var(--ink)" }}>{a.dropoff_code}</span>
                </div>
              )}

              {a.mission_status === "resting" && (
                <div
                  className="spread"
                  style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
                  role="status"
                >
                  <div>
                    <h3>
                      {restSecondsLeft > 0
                        ? tx("Mandatory 20-minute rest", "রক্তদানের পর ২০ মিনিট বিশ্রাম")
                        : tx("Your rest is over", "আপনার বিশ্রাম শেষ")}
                    </h3>
                    <p className="small">
                      {restSecondsLeft > 0
                        ? tx(
                            "The ride home unlocks automatically when this timer reaches zero. Please drink juice and rest.",
                            "এই সময় শেষ হলেই ফেরার রাইড খুলে যাবে। এর মধ্যে জুস খান ও বিশ্রাম নিন।",
                          )
                        : tx("The ride home is unlocked. Let your rider know when you are ready.", "ফেরার রাইড চালু হয়েছে। তৈরি হলে রাইডারকে জানান।")}
                    </p>
                  </div>
                  <span className="code-readout tabular" style={{ fontSize: "2rem", letterSpacing: "0.06em" }}>
                    {formatCountdown(restSecondsLeft)}
                  </span>
                </div>
              )}
            </div>
          )}

          {a.return_eligible && (a.mission_status === "cancelled" || a.mission_status === "failed_screening") && (
            <div className="banner cobalt" role="status">
              <span>
                <b>{tx("Your return ride home is covered", "আপনার বাসায় ফেরার রাইড নিশ্চিত")}</b>
                <span className="small" style={{ display: "block" }}>
                  {tx(
                    "Thank you for coming today. Your rider can take you home right away with no 20-minute wait.",
                    "আজ আসার জন্য ধন্যবাদ। ২০ মিনিট অপেক্ষা ছাড়াই আপনার রাইডার এখনই আপনাকে বাসায় পৌঁছে দেবেন।",
                  )}
                </span>
              </span>
            </div>
          )}

          {a.mission_status === "returning" && a.return_fare != null && (
            <p className="small tabular">
              {tx(`Return ride booked (Tk ${a.return_fare}). You pay nothing.`, `ফেরার রাইড বুক হয়েছে (Tk ${a.return_fare})। আপনার কোনো খরচ নেই।`)}
            </p>
          )}

          <div className="nav-action-bar">
            {(a.mission_status === "reserved" || a.mission_status === "en_route") && (
              <a className={a.travel_mode === "self" ? "btn red" : "btn secondary"} href={maps} target="_blank" rel="noopener noreferrer">
                {tx("Directions to hospital", "হাসপাতালে যাওয়ার রুট")}
              </a>
            )}
            {(a.mission_status === "reserved" || (a.mission_status === "en_route" && !a.pickup_at)) && a.travel_mode !== "self" && (
              <button className="btn secondary" type="button" disabled={busy} onClick={sharePinNow}>
                {tx("Share pickup pin", "পিকআপ পিন শেয়ার করুন")}
              </button>
            )}
            {/* Once the pickup is confirmed the donor is in the rider's hands, so cancelling from
                the phone stops being a valid action: the counter resolves it instead. */}
            {!a.pickup_at && (a.mission_status === "reserved" || a.mission_status === "en_route") && (
              <button className="btn secondary" type="button" disabled={busy} onClick={cancelTrip}>
                {tx("I cannot come anymore", "আমি আর আসতে পারব না")}
              </button>
            )}
          </div>
          <p className="small">{tx("Messages from the family appear below. Phone numbers are never shared in chat.", "পরিবারের বার্তা নিচে দেখা যাবে। চ্যাটে ফোন নম্বর কখনো শেয়ার হয় না।")}</p>
        </section>
      )}

      {a.response === "declined" && !goingHome && !result && (
        <div className="banner">
          {a.mission_id
            ? tx("This visit has ended. Thank you.", "এই ভিজিট শেষ হয়েছে। ধন্যবাদ।")
            : tx("You said you cannot donate this time. Thanks for letting us know.", "আপনি জানিয়েছেন এবার রক্ত দিতে পারবেন না। জানানোর জন্য ধন্যবাদ।")}
        </div>
      )}
      {closed && (
        <div className="banner">{tx("This request is closed. Thank you for checking.", "এই অনুরোধটি বন্ধ হয়ে গেছে। খোঁজ নেওয়ার জন্য ধন্যবাদ।")}</div>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      {/* Safety / Ops Call Relay */}
      <section className="card stack" aria-labelledby="ops-help">
        <h2 id="ops-help">{tx("Need help right now?", "এখনই সাহায্য দরকার?")}</h2>
        <p className="small">
          {tx(
            "If anything feels wrong, ask ops to call or report it privately. Nobody is told who reported.",
            "কিছু ঠিক না লাগলে অপস টিমকে কল করতে বলুন, অথবা গোপনে অভিযোগ জানান। কাউকে বলা হয় না কে জানিয়েছে।",
          )}
        </p>
        <div className="row">
          <button
            className="btn secondary sm"
            type="button"
            onClick={async () => {
              setError("");
              try {
                await post(`/api/alerts/${requestId}/call-me`, { note: "asked from the app" });
                setResult({
                kind: "accepted",
                message: tx("Our team has your number and will call you.", "আমাদের টিমের কাছে আপনার নম্বর আছে, কল করবে।"),
              });
              } catch (e) {
                setError(errorText(e, lang));
              }
            }}
          >
            {tx("Ask us to call", "আমাদের কল করতে বলুন")}
          </button>
          <select
            className="input"
            style={{ flex: "1 1 190px", maxWidth: "100%" }}
            defaultValue=""
            aria-label={tx("Report this request", "এই অনুরোধের বিরুদ্ধে অভিযোগ")}
            onChange={async (e) => {
              if (!e.target.value) return;
              const select = e.target;
              setError("");
              try {
                await post(`/api/alerts/${requestId}/report`, { reason: select.value });
                setResult({
                kind: "declined",
                message: tx("Report recorded. Nobody is told who reported.", "অভিযোগ জমা হয়েছে। কাউকে বলা হয় না কে জানিয়েছে।"),
              });
              } catch (err) {
                setError(errorText(err, lang));
              }
              select.value = "";
            }}
          >
            <option value="">{tx("Report...", "অভিযোগ...")}</option>
            <option value="pressure">{tx("Pressure or begging", "চাপ বা টাকা চাওয়া")}</option>
            <option value="spam">{tx("Spam or fake", "স্প্যাম বা ভুয়া")}</option>
            <option value="offensive">{tx("Offensive", "আপত্তিকর")}</option>
            <option value="other">{tx("Something else", "অন্য কিছু")}</option>
          </select>
        </div>
      </section>

      {a.response === "accepted" && a.mission_id && (
        <Thread
          requestId={a.request_id}
          closed={["completed", "cancelled"].includes(a.mission_status ?? "") || ["closed", "cancelled"].includes(a.request_status)}
        />
      )}

      <div>
        <Link className="btn secondary" href="/donor">{tx("All my requests", "আমার সব অনুরোধ")}</Link>
      </div>
    </div>
  );
}
