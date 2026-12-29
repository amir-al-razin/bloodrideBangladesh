"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ApiError,
  COMPONENTS,
  get,
  GROUPS,
  postForm,
  REQUEST_MODES,
  type BloodComponent,
  type Community,
  type CreateRequestResponse,
  type Hospital,
  type HospitalNearbyResponse,
  type RequestMode,
} from "@/lib/api";
import { componentLabelLang, errorText, requestModeLabelLang, useLang } from "@/lib/i18n";

const URGENCY = [
  { value: "emergency", en: "Emergency (<6h)", bn: "জরুরি (৬ ঘণ্টার ভেতর)" },
  { value: "urgent", en: "Urgent (today)", bn: "আজই দরকার" },
  { value: "scheduled", en: "Scheduled", bn: "নির্ধারিত সময়" },
];

function localInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function RequestForm() {
  const router = useRouter();
  const params = useSearchParams();
  const fromQr = params.get("hospital");
  const { lang, tx } = useLang();
  const cLabel = (value: string | null | undefined) => componentLabelLang(value, lang);
  const mLabel = (value: string | null | undefined) => requestModeLabelLang(value, lang);

  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [hospitalId, setHospitalId] = useState(fromQr ?? "");
  const [nearbyFor, setNearbyFor] = useState<{ id: string; data: HospitalNearbyResponse } | null>(null);
  const [group, setGroup] = useState("");
  const [component, setComponent] = useState<BloodComponent>("whole_blood");
  const [requestMode, setRequestMode] = useState<RequestMode>("voluntary");
  const [bags, setBags] = useState("1");
  const [urgency, setUrgency] = useState("urgent");
  const [neededBy, setNeededBy] = useState(() => localInput(new Date(Date.now() + 3 * 3600_000)));
  const [patientUhid, setPatientUhid] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [slip, setSlip] = useState<File | null>(null);
  const [circle, setCircle] = useState("");
  const [circleCode, setCircleCode] = useState("");
  const [needsFareHelp, setNeedsFareHelp] = useState(false);
  const [circles, setCircles] = useState<Community[]>([]);
  const [busy, setBusy] = useState(false);
  // The page is kept alive when you leave it, so clear "Sending..." for anyone who presses Back.
  useEffect(() => () => setBusy(false), []);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const minNeededBy = useMemo(() => localInput(new Date()), []);
  // Development only: the sandbox offers a sample slip photo so a walkthrough needs no file picker.
  const [devMode, setDevMode] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [slipNote, setSlipNote] = useState("");

  useEffect(() => {
    get<Hospital[]>("/api/hospitals")
      .then(setHospitals)
      .catch(() => setOffline(true));
    get<Community[]>("/api/communities").then(setCircles).catch(() => {});
  }, [tx]);

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_DEV_SANDBOX !== "1") return;
    let alive = true;
    fetch("/api/dev/state", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (alive) setDevMode(Boolean(data)); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!hospitalId) return;
    get<HospitalNearbyResponse>(`/api/hospitals/${hospitalId}/donors`)
      .then((data) => setNearbyFor({ id: hospitalId, data }))
      .catch(() => {});
  }, [hospitalId]);

  const nearby = nearbyFor && nearbyFor.id === hospitalId ? nearbyFor.data : null;

  const stockByGroup = useMemo(() => {
    const map: Record<string, number> = {};
    if (!nearby?.stock) return map;
    for (const s of nearby.stock) {
      if (s.component === component) {
        map[s.blood_group] = s.units_available;
      }
    }
    return map;
  }, [nearby, component]);

  const selectedStock = group ? stockByGroup[group] ?? 0 : null;
  const bagsCount = Math.min(6, Math.max(1, Number(bags) || 1));
  const nearbyDonorCount = nearby && group ? nearby.groups[group] ?? 0 : null;

  const preview = useMemo(() => (slip ? URL.createObjectURL(slip) : ""), [slip]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const hospital = hospitals.find((h) => String(h.hospital_id) === hospitalId);
  const urgLabel = URGENCY.find((u) => u.value === urgency);

  function stepBags(delta: number) {
    const next = Math.min(6, Math.max(1, bagsCount + delta));
    setBags(String(next));
  }

  async function useSampleSlip() {
    setError("");
    setSlipNote("");
    setSampleBusy(true);
    try {
      const res = await fetch("/api/dev/sample-slip", { cache: "no-store" });
      if (!res.ok) {
        setError(tx("The sample slip is only available in development", "নমুনা স্লিপ শুধু ডেভেলপমেন্টে পাওয়া যায়"));
        return;
      }
      const blob = await res.blob();
      setSlip(new File([blob], "sample-requisition-slip.png", { type: blob.type || "image/png" }));
      setSlipNote(
        tx(
          "Sample slip attached. Check the blood group, then send.",
          "নমুনা স্লিপ যোগ করা হয়েছে। রক্তের গ্রুপ দেখে নিন, তারপর পাঠান।",
        ),
      );
    } catch (err) {
      setError(errorText(err, lang) || tx("Could not load the sample slip", "নমুনা স্লিপ লোড করা গেল না"));
    } finally {
      setSampleBusy(false);
    }
  }

  function onPickSlip(file: File | null) {
    setError("");
    setSlipNote("");
    if (!file) {
      setSlip(null);
      return;
    }
    if (!file.type.startsWith("image/")) {
      setSlip(null);
      setError(tx("Please choose an image file (JPG or PNG).", "দয়া করে একটি ছবির ফাইল (JPG বা PNG) বেছে নিন।"));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setSlip(null);
      setError(tx("Slip photo must be under 5 MB.", "স্লিপের ছবি ৫ মেগাবাইটের কম হতে হবে।"));
      return;
    }
    setSlip(file);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setAttempted(true);
    setError("");
    if (!hospitalId) return setError(tx("Choose the hospital.", "হাসপাতাল বেছে নিন।"));
    if (!group) return setError(tx("Choose the blood group.", "রক্তের গ্রুপ বেছে নিন।"));
    if (!slip) return setError(tx("Add a photo of the doctor’s slip.", "ডাক্তারের স্লিপের ছবি যোগ করুন।"));
    const form = new FormData();
    form.set("hospital_id", hospitalId);
    form.set("blood_group", group);
    form.set("component", component);
    form.set("request_mode", requestMode);
    form.set("bags_needed", bags);
    form.set("urgency", urgency);
    form.set("needed_by", neededBy);
    if (patientUhid.trim()) {
      form.set("patient_uhid", patientUhid.trim());
    }
    form.set("full_name", name);
    form.set("phone", phone);
    if (circle) {
      form.set("community_id", circle);
    }
    if (circleCode.trim()) {
      form.set("community_code", circleCode.trim().toUpperCase());
    }
    form.set("needs_fare_help", needsFareHelp ? "true" : "false");
    form.set("slip", slip);
    setBusy(true);
    try {
      const res = await postForm<CreateRequestResponse>("/api/requests", form);
      router.push(`/track/${res.tracking_token}`);
    } catch (err) {
      if ((err instanceof ApiError && err.status === 413) || (err instanceof Error && /413|payload too large|entity too large/i.test(err.message))) {
        setError(tx("Slip photo is too large (max 5 MB). Choose a smaller photo.", "স্লিপের ছবিটি অনেক বড় (সর্বোচ্চ ৫ মেগাবাইট)। ছোট ছবি বেছে নিন।"));
      } else {
        setError(errorText(err, lang));
      }
      setBusy(false);
    }
  }

  const telemetryClass =
    nearby && group && selectedStock !== null
      ? selectedStock >= bagsCount
        ? "telemetry has-stock"
        : selectedStock > 0
          ? "telemetry low-stock"
          : "telemetry"
      : "telemetry";

  return (
    <form onSubmit={submit} className="form-split" style={{ marginTop: 24 }}>
      <div>
        <div className="form-section">
          <h2>{tx("Hospital & blood needed", "হাসপাতাল ও প্রয়োজনীয় রক্ত")}</h2>
          <p>{tx("Select the admitted hospital, patient blood group, and component.", "ভর্তি হওয়া হাসপাতাল, রক্তের গ্রুপ ও উপাদান বেছে নিন।")}</p>
        </div>

        {offline && (
          <div className="notice warn" role="alert" style={{ marginBottom: 12 }}>
            {tx("Can’t reach BloodRide right now. Check your connection.", "এখন BloodRide-এ পৌঁছানো যাচ্ছে না। ইন্টারনেট দেখুন।")}{" "}
            <button type="button" className="linklike" onClick={() => window.location.reload()}>
              {tx("Try again", "আবার চেষ্টা করুন")}
            </button>
          </div>
        )}

        {fromQr && hospital ? (
          <div className="telemetry" style={{ marginTop: 12 }}>
            <div>
              <b>{hospital.name}</b>
              <div className="small">{hospital.address} - {tx("from the QR poster", "QR পোস্টার থেকে")}</div>
            </div>
            <button type="button" className="linklike" onClick={() => router.replace("/request")}>{tx("Change", "বদলান")}</button>
          </div>
        ) : (
          <label className="field">
            <span>{tx("Hospital", "হাসপাতাল")}</span>
            <select className="input" aria-label={tx("Hospital", "হাসপাতাল")} aria-invalid={attempted && !hospitalId} value={hospitalId} onChange={(e) => setHospitalId(e.target.value)} required>
              <option value="">{tx("Choose a hospital", "হাসপাতাল বেছে নিন")}</option>
              {hospitals.map((h) => (
                <option key={h.hospital_id} value={h.hospital_id}>
                  {h.name}{h.address ? ` - ${h.address}` : ""}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="field">
          <span>{tx("Blood group", "রক্তের গ্রুপ")}</span>
          <div className="capsules" role="radiogroup" aria-label={tx("Blood group", "রক্তের গ্রুপ")} aria-invalid={attempted && !group}>
            {GROUPS.map((g) => (
              <label className="capsule" key={g}>
                <input
                  type="radio"
                  name="group"
                  value={g}
                  checked={group === g}
                  onChange={() => setGroup(g)}
                />
                <span>{g}</span>
              </label>
            ))}
          </div>
          <div className={telemetryClass} aria-live="polite">
            {nearby && group && selectedStock !== null ? (
              <>
                <span>
                  <b>{group} {cLabel(component)}:</b>{" "}
                  {selectedStock >= bagsCount
                    ? tx(
                        `${selectedStock} units on shelf - staff can issue right away`,
                        `শেলফে ${selectedStock} ইউনিট আছে - স্টাফ এখনই দিতে পারবেন`,
                      )
                    : selectedStock > 0
                      ? tx(
                          `${selectedStock} shelf units - partial stock or donor dispatch`,
                          `শেলফে ${selectedStock} ইউনিট - আংশিক স্টক, বাকিটা ডোনার পাঠানো হবে`,
                        )
                      : tx("No shelf units right now - live donor dispatch", "এখন শেলফে ইউনিট নেই - সরাসরি ডোনার পাঠানো হবে")}
                </span>
                <span className="tabular" style={{ fontWeight: 700 }}>
                  {tx(
                    `${nearbyDonorCount ?? 0} donors within ${nearby.radius_km} km`,
                    `${nearby.radius_km} কিমি ভেতরে ${nearbyDonorCount ?? 0} জন ডোনার`,
                  )}
                </span>
              </>
            ) : (
              <span>
                {hospitalId
                  ? tx("Pick a blood group to check live shelf stock and nearby donors.", "রক্তের গ্রুপ বেছে নিলে লাইভ স্টক ও আশেপাশের ডোনার দেখা যাবে।")
                  : tx("Choose a hospital and blood group to check live shelf stock.", "হাসপাতাল ও রক্তের গ্রুপ বেছে নিলে লাইভ স্টক দেখা যাবে।")}
              </span>
            )}
          </div>
        </div>

        <div className="form-row-2">
          <label className="field" style={{ marginTop: 0 }}>
            <span>{tx("Component", "উপাদান")}</span>
            <select
              className="input"
              aria-label={tx("Blood component", "রক্তের উপাদান")}
              value={component}
              onChange={(e) => setComponent(e.target.value as BloodComponent)}
            >
              {COMPONENTS.map((c) => (
                <option key={c.value} value={c.value}>{cLabel(c.value)}</option>
              ))}
            </select>
          </label>

          <div className="field" style={{ marginTop: 0 }}>
            <span>{tx("Bags", "কত ব্যাগ প্রয়োজন")}</span>
            <div className="stepper" role="group" aria-label={tx("Bags needed", "প্রয়োজনীয় ব্যাগ")}>
              <button
                type="button"
                className="stepper-btn"
                aria-label={tx("Decrease bags", "ব্যাগ কমান")}
                disabled={bagsCount <= 1}
                onClick={() => stepBags(-1)}
              >
                -
              </button>
              <span className="stepper-val">{bagsCount}</span>
              <button
                type="button"
                className="stepper-btn"
                aria-label={tx("Increase bags", "ব্যাগ বাড়ান")}
                disabled={bagsCount >= 6}
                onClick={() => stepBags(1)}
              >
                +
              </button>
            </div>
          </div>
        </div>

        <div className="field">
          <span>{tx("Urgency", "জরুরি অবস্থা")}</span>
          <div className="seg-track" role="radiogroup" aria-label={tx("Urgency", "জরুরি অবস্থা")}>
            {URGENCY.map((u) => {
              const active = urgency === u.value;
              const cls = active ? (u.value === "emergency" ? "seg-opt on-crimson" : "seg-opt on") : "seg-opt";
              return (
                <button
                  key={u.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={cls}
                  onClick={() => setUrgency(u.value)}
                >
                  {tx(u.en, u.bn)}
                </button>
              );
            })}
          </div>
        </div>

        <label className="field">
          <span>{tx("Request mode", "আবেদনের ধরন")}</span>
          <select
            className="input"
            aria-label={tx("Request mode", "আবেদনের ধরন")}
            value={requestMode}
            onChange={(e) => setRequestMode(e.target.value as RequestMode)}
          >
            {REQUEST_MODES.map((m) => (
                <option key={m.value} value={m.value}>{mLabel(m.value)}</option>
              ))}
            </select>
            <span className="hint">
              {lang === "bn"
                ? requestMode === "stock_swap"
                  ? "শেলফে থাকলে স্টক থেকে দিন, ২৪ ঘণ্টার মধ্যে রিপ্লেস করুন"
                  : "আশেপাশের স্বেচ্ছাসেবী ডোনারদের জানান"
                : REQUEST_MODES.find((m) => m.value === requestMode)?.note}
            </span>
        </label>

        <div className="grid two">
          <label className="field">
            <span>{tx("Needed by", "কখন প্রয়োজন")}</span>
            <input className="input tabular" type="datetime-local" required min={minNeededBy} value={neededBy} onChange={(e) => setNeededBy(e.target.value)} />
            <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>
              {[
                { label: tx("Now", "এখনই"), hours: 0 },
                { label: tx("+1h", "+১ ঘণ্টা"), hours: 1 },
                { label: tx("+3h", "+৩ ঘণ্টা"), hours: 3 },
                { label: tx("+6h", "+৬ ঘণ্টা"), hours: 6 },
              ].map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  className="btn ghost sm"
                  onClick={() => setNeededBy(localInput(new Date(Date.now() + chip.hours * 3600_000)))}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </label>
          <label className="field">
            <span>{tx("Patient UHID (optional)", "রোগীর UHID (ঐচ্ছিক)")}</span>
            <input
              className="input tabular"
              maxLength={32}
              placeholder="e.g. H-240918"
              value={patientUhid}
              onChange={(e) => setPatientUhid(e.target.value)}
            />
            <span className="hint">{tx("Printed on the hospital requisition slip, if available.", "হাসপাতালের রিকুইজিশন স্লিপে লেখা থাকলে দিন।")}</span>
          </label>
        </div>

        <details style={{ marginTop: 20, borderTop: "var(--hairline)", paddingTop: 12 }}>
          <summary className="small" style={{ cursor: "pointer", fontWeight: 600, minHeight: 44, display: "flex", alignItems: "center", color: "var(--ink)" }}>
            {tx("Trust circle priority (Round 0) - optional", "বিশ্বস্ত সার্কেল অগ্রাধিকার (রাউন্ড ০) - ঐচ্ছিক")}
          </summary>
          <div style={{ paddingTop: 8 }}>
            <p className="small">
              {tx(
                "With a valid family invite code from a circle leader, Round 0 alerts that trusted circle first before widening by distance. Without a code, the search runs standard distance rounds (5 km to 35 km).",
                "সার্কেল লিডারের কাছ থেকে বৈধ পারিবারিক ইনভাইট কোড থাকলে রাউন্ড ০ আগে ওই বিশ্বস্ত সার্কেলকে জানায়, পরে দূরত্ব বাড়ায়। কোড না থাকলে সাধারণ দূরত্ব রাউন্ডে (৫ থেকে ৩৫ কিমি) খোঁজা হয়।",
              )}
            </p>
            <div className="grid two" style={{ marginTop: 10 }}>
              <label className="field" style={{ marginTop: 0 }}>
                <span>{tx("Community / Trust Circle", "কমিউনিটি / বিশ্বস্ত সার্কেল")}</span>
                <select className="input" value={circle} onChange={(e) => setCircle(e.target.value)}>
                  <option value="">{tx("No specific circle", "নির্দিষ্ট কোনো সার্কেল নেই")}</option>
                  {circles.map((c) => <option key={c.community_id} value={c.community_id}>{c.name} ({c.kind})</option>)}
                </select>
              </label>
              <label className="field" style={{ marginTop: 0 }}>
                <span>{tx("Family invite code", "পারিবারিক ইনভাইট কোড")}</span>
                <input
                  className="input tabular"
                  placeholder="e.g. BR-A1B2C3D4"
                  maxLength={24}
                  value={circleCode}
                  onChange={(e) => setCircleCode(e.target.value.toUpperCase())}
                />
              </label>
            </div>
          </div>
        </details>

        <div className="form-section">
          <h2>{tx("Your details & requisition slip", "আপনার তথ্য ও রিকুইজিশন স্লিপ")}</h2>
          <p>{tx("Only the hospital staff see your number. No account needed.", "আপনার নম্বর শুধু হাসপাতালের স্টাফ দেখবেন। অ্যাকাউন্ট খোলার দরকার নেই।")}</p>
        </div>

        <div className="grid two">
          <label className="field">
            <span>{tx("Your name", "আপনার নাম")}</span>
            <input className="input" autoComplete="name" required minLength={2} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            <span>{tx("Mobile number", "মোবাইল নম্বর")}</span>
            <input className="input tabular" inputMode="tel" autoComplete="tel" placeholder="01712345678" required value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
        </div>

        <div className="field">
          <span>{tx("Doctor’s slip", "ডাক্তারের স্লিপ")}</span>
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            aria-label={tx("Take photo of doctor's slip", "ডাক্তারের স্লিপের ছবি তুলুন")}
            onChange={(e) => onPickSlip(e.target.files?.[0] ?? null)}
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            aria-label={tx("Choose doctor's slip from gallery", "গ্যালারি থেকে ডাক্তারের স্লিপ বাছুন")}
            onChange={(e) => onPickSlip(e.target.files?.[0] ?? null)}
          />
          <div className="upload" aria-invalid={attempted && !slip}>
            {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
            {preview ? <img className="thumb" src={preview} alt={tx("Slip preview", "স্লিপের প্রিভিউ")} /> : <span className="thumb" aria-hidden="true">SLIP</span>}
            <div className="stack" style={{ gap: 8, flex: 1 }}>
              <span>
                <b>{slip ? tx("Slip added (under 5 MB)", "স্লিপ যোগ হয়েছে (৫ মেগাবাইটের কম)") : tx("Add a photo of the Doctor’s slip", "হাসপাতালের রিকুইজিশন স্লিপের ছবি দিন")}</b>
                <span className="small" style={{ display: "block" }}>{tx("Must show hospital header, blood group, Emp. ID / BMDC, and date (max 5 MB)", "হাসপাতালের নাম, রক্তের গ্রুপ, Emp. ID / BMDC ও তারিখ স্পষ্ট দেখা যেতে হবে (সর্বোচ্চ ৫ মেগাবাইট)")}</span>
              </span>
              <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                <button type="button" className="btn ghost sm" onClick={() => cameraInputRef.current?.click()}>
                  {tx("Take photo", "ছবি তুলুন")}
                </button>
                <button type="button" className="btn ghost sm" onClick={() => galleryInputRef.current?.click()}>
                  {tx("Choose from gallery", "গ্যালারি থেকে বাছুন")}
                </button>
              </div>
            </div>
          </div>
          {devMode && (
            <div className="row" style={{ marginTop: 10, gap: 10 }}>
              <button type="button" className="btn ghost sm" disabled={sampleBusy} onClick={useSampleSlip}>
                {sampleBusy ? tx("Loading slip...", "স্লিপ লোড হচ্ছে...") : tx("Use sample slip", "নমুনা স্লিপ ব্যবহার করুন")}
              </button>
              {slipNote && <span className="small" role="status">{slipNote}</span>}
            </div>
          )}
        </div>

        <div className="field" style={{ paddingTop: 6 }}>
          <label className="switch">
            <span>
              <b style={{ display: "block" }}>{tx("Need help with the rider escort fare?", "রাইডারের ভাড়ায় সাহায্য দরকার?")}</b>
              <span className="small">{tx("Request sponsorship from a Campus Charity Fund (blood is always free).", "ক্যাম্পাস চ্যারিটি ফান্ডের সহায়তা চান (রক্ত সবসময় বিনামূল্যে)।")}</span>
            </span>
            <input type="checkbox" checked={needsFareHelp} onChange={(e) => setNeedsFareHelp(e.target.checked)} />
            <span className="track" aria-hidden="true" />
          </label>
        </div>

        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn red lg block" style={{ marginTop: 24 }} disabled={busy}>
          {busy ? tx("Sending...", "পাঠানো হচ্ছে...") : tx("Send request to the hospital", "রক্তের আবেদন জমা দিন")}
        </button>
        <p className="small" style={{ marginTop: 12, textAlign: "center" }}>{tx("Blood is always free. Nobody may ask you for money for it.", "রক্ত সবসময় বিনামূল্যে। এর জন্য কেউ টাকা চাইতে পারবে না।")}</p>
      </div>

      <aside className="dark-card summary-sticky">
        <div>
          <span className="pill-badge crimson tabular">
            {group || tx("Select blood group", "রক্তের গ্রুপ বেছে নিন")} - {bagsCount} {tx(bagsCount === 1 ? "bag" : "bags", "ব্যাগ")}
          </span>
          <h2 style={{ marginTop: 14 }}>{tx("Live intake summary", "লাইভ সারসংক্ষেপ")}</h2>
          <p style={{ marginTop: 6 }}>
            {tx(
              "Blood bank staff inspect your slip photo first. Approved requests check shelf stock or alert nearby eligible donors right away.",
              "প্রথমে ব্লাড ব্যাংকের স্টাফ আপনার স্লিপের ছবি দেখেন। অনুমোদনের পর শেলফ স্টক দেখা হয়, না হলে আশেপাশের উপযুক্ত ডোনারদের সঙ্গে সঙ্গে জানানো হয়।",
            )}
          </p>
        </div>

        <ul className="summary-list">
          <li className="summary-row">
            <span className="summary-k">{tx("Hospital", "হাসপাতাল")}</span>
            <span className="summary-v">{hospital?.name ?? tx("Not selected", "বেছে নেওয়া হয়নি")}</span>
          </li>
          <li className="summary-row">
            <span className="summary-k">{tx("Component", "উপাদান")}</span>
            <span className="summary-v">{cLabel(component)}</span>
          </li>
          <li className="summary-row">
            <span className="summary-k">{tx("Mode", "ধরন")}</span>
            <span className="summary-v">{mLabel(requestMode)}</span>
          </li>
          <li className="summary-row">
            <span className="summary-k">{tx("Urgency", "জরুরি অবস্থা")}</span>
            <span className="summary-v">{urgLabel ? tx(urgLabel.en, urgLabel.bn) : ""}</span>
          </li>
          <li className="summary-row">
            <span className="summary-k">{tx("Shelf stock", "শেলফ স্টক")}</span>
            <span className="summary-v">
              {nearby && group && selectedStock !== null
                ? tx(`${selectedStock} units`, `${selectedStock} ইউনিট`)
                : tx("Waiting", "অপেক্ষায়")}
            </span>
          </li>
          <li className="summary-row">
            <span className="summary-k">{tx("Nearby donors", "আশেপাশের ডোনার")}</span>
            <span className="summary-v">
              {nearby && group
                ? tx(`${nearbyDonorCount ?? 0} within ${nearby.radius_km} km`, `${nearby.radius_km} কিমি ভেতরে ${nearbyDonorCount ?? 0} জন`)
                : tx("Waiting", "অপেক্ষায়")}
            </span>
          </li>
        </ul>

        <p className="small" style={{ margin: 0 }}>
          {tx(
            "Donor phone numbers are never shared with families. A private tracking link opens right after submission.",
            "ডোনারের ফোন নম্বর কখনো পরিবারকে দেওয়া হয় না। জমা দেওয়ার সঙ্গে সঙ্গেই একটি ব্যক্তিগত ট্র্যাকিং লিংক খুলে যায়।",
          )}
        </p>
      </aside>
    </form>
  );
}
