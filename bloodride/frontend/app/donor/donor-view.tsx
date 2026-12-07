"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { daysUntil, get, getMe, post, when, type Me } from "@/lib/api";
import { enablePush } from "@/lib/push";
import Join from "./join";
import LocationField, { type Spot } from "./location-field";

type Profile = {
  donor_id: number; full_name: string; phone: string; blood_group: string;
  community_id: number | null; community: string | null; community_kind: string | null;
  health_verdict: "can_donate" | "wait" | "cannot" | null; can_donate_from: string | null;
  quiet_hours: string | null; max_km: string; alerts_per_week: number;
  invites_joined: number;
  is_available: boolean; next_eligible_date: string | null; current_location_at: string | null; last_donated: string | null;
  donations: number; times_shown: number; web_push: boolean; telegram: boolean;
};
type Alert = {
  request_id: number; distance_km: string; response: string; sent_at: string; seen_at: string | null;
  blood_group: string; urgency: string; needed_by: string; request_status: string; hospital: string;
};
type History = {
  donations: { donation_id: number; donated_on: string; source: string; hospital: string | null }[];
  missions: { mission_id: number; status: string; created_at: string; hospital: string; blood_group: string }[];
};
type Community = { community_id: number; name: string; kind: string };

const ANSWER: Record<string, [string, string]> = {
  pending: ["Waiting for you", "red"], accepted: ["You said yes", "green"], declined: ["You said no", ""], backup: ["Backup", "amber"],
};

type Lang = "en" | "bn";
const COPY: Record<Lang, Record<string, string>> = {
  en: {
    canDonate: "You can donate today",
    availableTitle: "Available for alerts",
    availableOn: "You’ll be alerted for nearby requests.",
    availableOff: "Paused. No alerts until you turn this on.",
    requests: "Requests",
    history: "History",
    settings: "Settings",
    limitsTitle: "How often we may ask",
    limitsLead: "Your limits, not ours. We cannot alert you more often, further away, or later than this.",
    quietHours: "Quiet hours",
    quietHint: "No alerts in this window, except a true emergency. Leave it empty for none.",
    maxKm: "How far I will travel",
    perWeek: "Alerts in a week",
    language: "Language",
    signOut: "Sign out",
  },
  bn: {
    canDonate: "আপনি আজ রক্ত দিতে পারবেন",
    availableTitle: "অ্যালার্টের জন্য প্রস্তুত",
    availableOn: "আশেপাশের অনুরোধ এলে আপনাকে জানানো হবে।",
    availableOff: "বিরতিতে আছেন। চালু না করা পর্যন্ত কোনো অ্যালার্ট আসবে না।",
    requests: "অনুরোধ",
    history: "ইতিহাস",
    settings: "সেটিংস",
    limitsTitle: "কত ঘন ঘন অ্যালার্ট পাবেন",
    limitsLead: "সীমা আপনার হাতে। এর বেশি, এর দূরে বা নিরব সময়ে আমরা অ্যালার্ট পাঠাব না।",
    quietHours: "নিরব সময়",
    quietHint: "জরুরি অবস্থা ছাড়া এই সময়ে কোনো অ্যালার্ট আসবে না। ফাঁকা রাখলে সবসময় খোলা থাকবে।",
    maxKm: "সর্বোচ্চ দূরত্ব",
    perWeek: "সপ্তাহে সর্বোচ্চ অ্যালার্ট",
    language: "ভাষা",
    signOut: "সাইন আউট",
  },
};

export default function DonorView() {
  const router = useRouter();
  const next = useSearchParams().get("next");
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  const loadMe = useCallback(() => {
    getMe().then((m) => {
      setMe(m);
      if (m?.is_donor && next?.startsWith("/alert/")) router.replace(next);
    }).catch(() => setMe(null));
  }, [next, router]);

  useEffect(loadMe, [loadMe]);

  if (me === undefined) return <p className="muted">Loading…</p>;
  if (!me) return <Join onDone={loadMe} />;
  if (!me.is_donor) {
    return (
      <div className="notice warn" style={{ marginTop: 28 }}>
        You are signed in as {me.full_name}, which is not a donor account.{" "}
        <button className="linklike" onClick={async () => { await post("/api/auth/logout"); setMe(null); }}>Sign out</button>
      </div>
    );
  }
  return <Dashboard onSignOut={() => setMe(null)} />;
}

function Dashboard({ onSignOut }: { onSignOut: () => void }) {
  const [p, setP] = useState<Profile | null>(null);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [tab, setTab] = useState<"alerts" | "history" | "settings">("alerts");
  const [lang, setLang] = useState<Lang>(() =>
    typeof window !== "undefined" && window.localStorage.getItem("br_lang") === "bn" ? "bn" : "en"
  );
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  function switchLang(next: Lang) {
    setLang(next);
    if (typeof window !== "undefined") window.localStorage.setItem("br_lang", next);
  }
  const t = COPY[lang];

  const load = useCallback(() => {
    get<Profile>("/api/me/profile").then(setP).catch((e) => setError(e.message));
    get<Alert[]>("/api/me/alerts").then(setAlerts).catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(() => get<Alert[]>("/api/me/alerts").then(setAlerts).catch(() => {}), 15_000);
    return () => clearInterval(t);
  }, [load]);

  // Ask for fresh location each time the donor opens the site; server rounds to ~200 m and uses it for 6 h.
  useEffect(() => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        post("/api/me/current-location", { lat: pos.coords.latitude, lng: pos.coords.longitude })
          .then(() => get<Profile>("/api/me/profile").then(setP).catch(() => {}))
          .catch(() => {});
      },
      () => {},
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 5 * 60 * 1000 }
    );
  }, []);

  async function save(body: object, done?: string) {
    try {
      setP(await post<Profile>("/api/me/settings", body));
      if (done) setNote(done);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (error && !p) return <p className="error">{error}</p>;
  if (!p) return <p className="muted">Loading your profile…</p>;

  const wait = daysUntil(p.next_eligible_date);
  const waiting = alerts.filter((a) => a.response === "pending" && ["open", "searching"].includes(a.request_status));

  return (
    <>
      <section className="card accent" style={{ marginTop: 28 }}>
        <div className="row" style={{ alignItems: "center" }}>
          <div className="group-badge">{p.blood_group}</div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <h2>{p.full_name}</h2>
            <p style={{ fontWeight: 700, marginTop: 4 }} className={wait ? "" : "red"}>
              {wait ? `Resting: you can give again in ${wait} day${wait === 1 ? "" : "s"} (${new Date(p.next_eligible_date + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" })})` : t.canDonate}
            </p>
            <span className="small">
              {p.donations} donation{p.donations === 1 ? "" : "s"} recorded
              {p.community ? ` · ${p.community}` : ""}
              {p.current_location_at ? ` · location fresh (${when(p.current_location_at)}, ~200 m)` : ""}
            </span>
          </div>
          <button className="btn ghost sm" type="button" onClick={() => switchLang(lang === "en" ? "bn" : "en")}>
            {lang === "en" ? "বাংলা" : "English"}
          </button>
        </div>
        <label className="switch" style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid var(--gray)" }}>
          <span>
            <b>{t.availableTitle}</b>
            <span className="small" style={{ display: "block" }}>{p.is_available ? t.availableOn : t.availableOff}</span>
          </span>
          <input type="checkbox" checked={p.is_available} onChange={(e) => save({ is_available: e.target.checked })} />
          <span className="track" />
        </label>
      </section>

      {!p.web_push && <PushPrompt onOn={load} />}

      <div className="tabs">
        <button className={tab === "alerts" ? "on" : ""} onClick={() => setTab("alerts")}>
          {t.requests}{waiting.length > 0 && <span className="count">{waiting.length}</span>}
        </button>
        <button className={tab === "history" ? "on" : ""} onClick={() => setTab("history")}>{t.history}</button>
        <button className={tab === "settings" ? "on" : ""} onClick={() => setTab("settings")}>{t.settings}</button>
      </div>

      {note && <p className="notice ok" role="status" style={{ marginBottom: 16 }}>{note}</p>}
      {error && <p className="error">{error}</p>}

      {tab === "alerts" && <Alerts alerts={alerts} />}
      {tab === "history" && <HistoryTab onChange={load} />}
      {tab === "settings" && <Settings p={p} save={save} onSignOut={onSignOut} onNote={setNote} lang={lang} onLang={switchLang} />}
    </>
  );
}

function PushPrompt({ onOn }: { onOn: () => void }) {
  const [msg, setMsg] = useState("");
  return (
    <div className="notice warn" style={{ marginTop: 16 }}>
      <div className="spread">
        <span><b>Turn on notifications</b> so you hear about requests even when this page is closed.</span>
        <button className="btn sm" onClick={async () => { const r = await enablePush(); setMsg(r.message); if (r.ok) onOn(); }}>Turn on</button>
      </div>
      {msg && <p className="small" style={{ marginTop: 8 }}>{msg}</p>}
    </div>
  );
}

function Alerts({ alerts }: { alerts: Alert[] }) {
  if (alerts.length === 0) {
    return <p className="card soft">No requests yet. When a hospital near you needs your blood group, it appears here and on your phone.</p>;
  }
  return (
    <ul className="list card">
      {alerts.map((a) => {
        const closed = !["open", "searching"].includes(a.request_status);
        const [label, tone] = closed && a.response === "pending" ? ["Closed", ""] : ANSWER[a.response] ?? [a.response, ""];
        return (
          <li key={a.request_id}>
            <span className="row nowrap">
              <span className="group-badge sm">{a.blood_group}</span>
              <span>
                <b>{a.hospital}</b>
                <span className="small" style={{ display: "block" }}>{a.distance_km} km from you · {a.urgency} · {when(a.sent_at)}</span>
              </span>
            </span>
            <span className="row">
              <span className={`tag ${tone}`}>{label}</span>
              <Link className={`btn sm ${a.response === "pending" && !closed ? "red" : "ghost"}`} href={`/alert/${a.request_id}`}>
                {a.response === "pending" && !closed ? "Answer" : "View"}
              </Link>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function HistoryTab({ onChange }: { onChange: () => void }) {
  const [h, setH] = useState<History | null>(null);
  const [date, setDate] = useState("");
  const [msg, setMsg] = useState("");

  const load = useCallback(() => {
    get<History>("/api/me/history").then(setH).catch(() => {});
  }, []);
  useEffect(load, [load]);

  async function report(e: React.FormEvent) {
    e.preventDefault();
    try {
      await post("/api/me/donations", { donated_on: date });
      setMsg("Saved. Your 90-day rest starts from that date.");
      setDate("");
      load();
      onChange();
    } catch (err) {
      setMsg((err as Error).message);
    }
  }

  return (
    <div className="stack">
      <section className="card">
        <h3>Donations</h3>
        {h && h.donations.length === 0 && <p className="small" style={{ marginTop: 8 }}>None recorded yet.</p>}
        <ul className="list" style={{ marginTop: 12 }}>
          {h?.donations.map((d) => (
            <li key={d.donation_id}>
              <span>
                <b>{new Date(d.donated_on).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</b>
                <span className="small" style={{ display: "block" }}>{d.source === "bloodride" ? `Through BloodRide · ${d.hospital}` : "Reported by you"}</span>
              </span>
              {d.source === "bloodride" && (
                <a className="btn ghost sm" href={`/certificate/${d.donation_id}`}>Certificate</a>
              )}
            </li>
          ))}
        </ul>
      </section>

      <form className="card" onSubmit={report}>
        <h3>Donated somewhere else?</h3>
        <p className="small" style={{ marginTop: 4 }}>Tell us the date so we don’t alert you during your 90-day rest.</p>
        <div className="row" style={{ marginTop: 14 }}>
          <input className="input" style={{ flex: "1 1 200px" }} type="date" required value={date}
                 max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} />
          <button className="btn">Save</button>
        </div>
        {msg && <p className="small" style={{ marginTop: 10 }}>{msg}</p>}
      </form>

    </div>
  );
}

function Settings({ p, save, onSignOut, onNote, lang, onLang }: {
  p: Profile; save: (b: object, done?: string) => Promise<void>; onSignOut: () => void; onNote: (s: string) => void;
  lang: Lang; onLang: (l: Lang) => void;
}) {
  const t = COPY[lang];
  const [communities, setCommunities] = useState<Community[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [questions, setQuestions] = useState<{ q_key: string; question: string }[]>([]);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [tg, setTg] = useState<{ enabled: boolean; link: string | null } | null>(null);

  useEffect(() => {
    get<Community[]>("/api/communities").then(setCommunities).catch(() => {});
    get<{ q_key: string; question: string }[]>("/api/health/questions").then(setQuestions).catch(() => {});
    get<{ enabled: boolean; link: string | null }>("/api/me/telegram").then(setTg).catch(() => {});
  }, []);

  async function moveHome(s: Spot) {
    setSpot(s);
    await post("/api/me/location", { lat: s.lat, lng: s.lng });
    onNote(`Home area set to ${s.label}.`);
  }

  return (
    <div className="stack">
      <section className="card">
        <h3>Health</h3>
        <p className="small" style={{ marginTop: 4 }}>
          {p.health_verdict === "can_donate" ? "You can donate today."
            : p.health_verdict === "wait" ? `You can donate from ${p.can_donate_from}.`
            : p.health_verdict === "cannot" ? "Please talk to the blood bank doctor about donating."
            : "Please answer the health questions."}
        </p>
        <p className="small">Your answers are never stored. Only the result above is kept, so nothing about your health can leak.</p>
        <details style={{ marginTop: 10 }}>
          <summary className="small">Answer again</summary>
          <ul className="list" style={{ marginTop: 8 }}>
            {questions.map((q) => (
              <li key={q.q_key}>
                <label className="row" style={{ gap: 8 }}>
                  <input type="checkbox" checked={answers.includes(q.q_key)}
                         onChange={(e) => setAnswers(e.target.checked ? [...answers, q.q_key] : answers.filter((k) => k !== q.q_key))} />
                  <span className="small">{q.question}</span>
                </label>
              </li>
            ))}
          </ul>
          <button className="btn sm" onClick={async () => {
            await post("/api/me/health", { yes: answers });
            setAnswers([]);
            onNote("Thank you. Your result is updated.");
          }}>Save answers</button>
        </details>
      </section>

      <section className="card stack">
        <h3>{t.limitsTitle}</h3>
        <p className="small">{t.limitsLead}</p>
        <label className="field">
          <span>{t.language}</span>
          <select className="input" value={lang} onChange={(e) => onLang(e.target.value as Lang)}>
            <option value="en">English</option>
            <option value="bn">বাংলা (Bangla)</option>
          </select>
        </label>
        <label className="field">
          <span>{t.quietHours}</span>
          <input className="input" defaultValue={p.quiet_hours ?? ""} placeholder="22:00-07:00"
                 onBlur={(e) => save({ quiet_hours: e.target.value.trim() }, "Saved.")} />
          <span className="hint">{t.quietHint}</span>
        </label>
        <label className="field">
          <span>{t.maxKm}</span>
          <select className="input" value={Number(p.max_km)}
                  onChange={(e) => save({ max_km: Number(e.target.value) }, "Saved.")}>
            {[3, 5, 10, 15, 25, 40, 60].map((km) => <option key={km} value={km}>{km} km</option>)}
          </select>
        </label>
        <label className="field">
          <span>{t.perWeek}</span>
          <select className="input" value={p.alerts_per_week}
                  onChange={(e) => save({ alerts_per_week: Number(e.target.value) }, "Saved.")}>
            {[1, 2, 3, 5, 10, 20].map((n) => <option key={n} value={n}>{n} a week</option>)}
          </select>
        </label>
      </section>

      <section className="card">
        <h3>Location</h3>
        <LocationField value={spot} onChange={moveHome} />
        <label className="field">
          <span>Your circle</span>
          <select className="input" value={p.community_id ?? ""}
                  onChange={(e) => save(e.target.value ? { community_id: Number(e.target.value) } : { clear_community: true }, "Saved.")}>
            <option value="">None</option>
            {communities.map((c) => <option key={c.community_id} value={c.community_id}>{c.name} ({c.kind})</option>)}
          </select>
        </label>
      </section>

      <section className="card">
        <h3>Notifications</h3>
        <ul className="list" style={{ marginTop: 12 }}>
          <li><span>This browser</span>{p.web_push ? <span className="tag green">On</span> : <span className="tag">Off</span>}</li>
          {tg?.enabled && (
            <li>
              <span>Telegram</span>
              {p.telegram ? <span className="tag green">On</span> : <a className="btn sm" href={tg.link ?? "#"} target="_blank" rel="noreferrer">Link Telegram</a>}
            </li>
          )}
        </ul>
      </section>

      <div className="spread">
        <span className="small">Signed in as {p.phone}</span>
        <button className="btn ghost sm" onClick={async () => { await post("/api/auth/logout"); onSignOut(); }}>Sign out</button>
      </div>
    </div>
  );
}
