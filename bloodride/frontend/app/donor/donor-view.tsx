"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, daysUntil, get, getMe, post, when, type Me } from "@/lib/api";
import { enumLabel, errorText, healthQuestion, monthName, useLang } from "@/lib/i18n";
import { disablePush, enablePush, type PushResult } from "@/lib/push";
import AccountSecurity from "@/components/account-security";
import Join from "./join";
import LocationField, { type Spot } from "./location-field";

type Profile = {
  donor_id: number;
  full_name: string;
  phone: string;
  blood_group: string;
  community_id: number | null;
  community: string | null;
  community_kind: string | null;
  sex: "male" | "female" | null;
  pickup_landmark: string | null;
  health_verdict: "can_donate" | "wait" | "cannot" | null;
  can_donate_from: string | null;
  quiet_hours: string | null;
  max_km: string;
  alerts_per_week: number;
  invites_joined: number;
  is_available: boolean;
  next_eligible_date: string | null;
  current_location_at: string | null;
  last_donated: string | null;
  donations: number;
  web_push: boolean;
  telegram: boolean;
};

type Alert = {
  request_id: number;
  distance_km: string;
  response: string;
  sent_at: string;
  seen_at: string | null;
  blood_group: string;
  urgency: string;
  needed_by: string;
  request_status: string;
  hospital: string;
};

type History = {
  donations: { donation_id: number; donated_on: string; source: string; hospital: string | null; blood_group?: string | null }[];
  missions: { mission_id: number; status: string; created_at: string; hospital: string; blood_group: string }[];
};

type CertificateRow = {
  donation_id: number;
  donated_on: string;
  hospital: string;
  hospital_address: string | null;
  mission_id: number | null;
  check_in_feeling: "fine" | "unwell" | null;
  checked_in_at: string | null;
};

type Community = {
  community_id: number;
  name: string;
  kind: string;
  join_policy: string;
  email_domain: string | null;
};

// [English, Bangla, tone]
const ANSWER: Record<string, [string, string, string]> = {
  pending: ["Waiting for you", "আপনার উত্তরের অপেক্ষায়", "crimson"],
  accepted: ["You said yes", "আপনি রাজি হয়েছেন", "emerald"],
  declined: ["You said no", "আপনি রাজি হননি", ""],
  backup: ["Backup", "ব্যাকআপ", "ochre"],
};

// [English, Bangla, tone]
const MISSION_LABEL: Record<string, [string, string, string]> = {
  reserved: ["Reserved", "সংরক্ষিত", "cobalt"],
  en_route: ["Rider en route", "রাইডার আসছেন", "cobalt"],
  at_hospital: ["At hospital", "হাসপাতালে", "ochre"],
  donated: ["Donated", "রক্তদান সম্পন্ন", "emerald"],
  resting: ["Resting (20 min)", "বিশ্রাম (২০ মিনিট)", "emerald"],
  returning: ["Heading home", "বাসার পথে", "cobalt"],
  completed: ["Completed", "সম্পন্ন", "emerald"],
  cancelled: ["Cancelled", "বাতিল", ""],
  failed_screening: ["Not today", "আজ নয়", ""],
};

/** Pick the English or Bangla half of a bilingual label pair. */
function pick(pair: [string, string, string] | undefined, lang: Lang): [string, string] {
  if (!pair) return ["", ""];
  return [lang === "bn" ? pair[1] : pair[0], pair[2]];
}

type Lang = "en" | "bn";

/** "17 Mar" / "১৭ মার্চ". One formatter for every date on the donor's own screens. */
function dayMonth(iso: string | null | undefined, lang: Lang): string {
  if (!iso) return "";
  const d = new Date(iso.length <= 10 ? `${iso}T00:00:00` : iso);
  if (isNaN(d.getTime())) return iso;
  return `${d.getDate()} ${monthName(d, lang)}`;
}

/** "17 Mar 2026": history is read years later, so the year stays. */
function dayMonthYear(iso: string | null | undefined, lang: Lang): string {
  if (!iso) return "";
  const d = new Date(iso.length <= 10 ? `${iso}T00:00:00` : iso);
  if (isNaN(d.getTime())) return iso;
  return `${d.getDate()} ${monthName(d, lang)} ${d.getFullYear()}`;
}
const COPY: Record<Lang, Record<string, string>> = {
  en: {
    canDonate: "You can donate today",
    availableTitle: "Available for alerts",
    availableOn: "You will be alerted for nearby requests matching your limits.",
    availableOff: "Paused for new alerts. Active and answered missions remain visible below.",
    requests: "Requests & missions",
    history: "History",
    health: "Health gate",
    settings: "Settings & circle",
    cooldown: "Cooldown",
    limitsTitle: "Your alert limits",
    limitsLead: "Your limits, not ours. We cannot alert you more often, further away, or during quiet hours.",
    quietHours: "Quiet hours",
    quietHint: "No alerts in this window, except a true emergency. Leave empty for none.",
    maxKm: "Max travel distance",
    perWeek: "Alerts per week",
    language: "Language",
    signOut: "Sign out",
    activeMissions: "Active and answered missions",
  },
  bn: {
    canDonate: "আপনি আজ রক্ত দিতে পারবেন",
    availableTitle: "অ্যালার্টের জন্য প্রস্তুত",
    availableOn: "আপনার সীমা অনুযায়ী আশেপাশের অনুরোধ এলে জানানো হবে।",
    availableOff: "নতুন অ্যালার্ট বন্ধ আছে। চলমান ও উত্তর দেওয়া মিশন নিচে দেখতে পাবেন।",
    requests: "অনুরোধ ও মিশন",
    history: "ইতিহাস",
    health: "স্বাস্থ্য যাচাই",
    settings: "সেটিংস ও সার্কেল",
    cooldown: "কুলডাউন",
    limitsTitle: "আপনার অ্যালার্ট সীমা",
    limitsLead: "সীমা আপনার হাতে। এর বেশি, এর দূরে বা নিরব সময়ে আমরা অ্যালার্ট পাঠাব না।",
    quietHours: "নিরব সময়",
    quietHint: "জরুরি অবস্থা ছাড়া এই সময়ে কোনো অ্যালার্ট আসবে না। ফাঁকা রাখলে সবসময় খোলা থাকবে।",
    maxKm: "সর্বোচ্চ দূরত্ব",
    perWeek: "সপ্তাহে সর্বোচ্চ অ্যালার্ট",
    language: "ভাষা",
    signOut: "সাইন আউট",
    activeMissions: "চলমান ও উত্তর দেওয়া মিশন",
  },
};

type TabKey = "requests" | "history" | "health" | "settings";
const TAB_ORDER: TabKey[] = ["requests", "history", "health", "settings"];

export default function DonorView() {
  const router = useRouter();
  const next = useSearchParams().get("next");
  const { tx } = useLang();
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  const loadMe = useCallback(() => {
    getMe()
      .then((m) => {
        setMe(m);
        // Any same-origin path survives sign-in: /certificate/1814 used to be dropped silently
        // because only /alert/ was allowed (audit 10C P1-9). `//evil.example` is not same-origin.
        const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : null;
        if (m?.is_donor && safeNext) router.replace(safeNext);
      })
      .catch(() => setMe(null));
  }, [next, router]);

  useEffect(loadMe, [loadMe]);

  if (me === undefined) {
    return (
      <div className="stack" role="status" aria-live="polite" style={{ marginTop: 24, minHeight: "56vh" }}>
        <span className="sr-only">{tx("Loading your donor page", "আপনার ডোনার পেজ লোড হচ্ছে")}</span>
        <div className="skeleton" style={{ height: 168 }} aria-hidden="true" />
        <div className="skeleton" style={{ height: 96 }} aria-hidden="true" />
        <div className="skeleton" style={{ height: 220 }} aria-hidden="true" />
      </div>
    );
  }
  if (!me) return <Join onDone={loadMe} />;
  if (!me.is_donor) {
    return (
      <div className="banner ochre" style={{ marginTop: 28 }}>
        <span>
          {tx(
            `You are signed in as ${me.full_name}, which is not a donor account.`,
            `আপনি ${me.full_name} হিসাবে সাইন ইন করেছেন, এটি ডোনার অ্যাকাউন্ট নয়।`,
          )}
        </span>
        <button className="btn ghost sm" type="button" onClick={async () => { await post("/api/auth/logout"); setMe(null); }}>
          {tx("Sign out", "সাইন আউট")}
        </button>
      </div>
    );
  }
  return <Dashboard onSignOut={() => setMe(null)} />;
}

function Dashboard({ onSignOut }: { onSignOut: () => void }) {
  const [p, setP] = useState<Profile | null>(null);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [history, setHistory] = useState<History | null>(null);
  const [certs, setCerts] = useState<CertificateRow[]>([]);
  const [tab, setTab] = useState<"requests" | "history" | "health" | "settings">("requests");
  const { lang, tx, toggleLang } = useLang();
  const [locBusy, setLocBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const t = COPY[lang];

  // Roving tabindex: exactly one tab is reachable with Tab, the arrow keys move inside the list.
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  function focusTab(index: number) {
    const nextIndex = (index + TAB_ORDER.length) % TAB_ORDER.length;
    setTab(TAB_ORDER[nextIndex]);
    tabRefs.current[nextIndex]?.focus();
  }
  function onTabKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      focusTab(index + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      focusTab(index - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      focusTab(0);
    } else if (e.key === "End") {
      e.preventDefault();
      focusTab(TAB_ORDER.length - 1);
    }
  }

  const load = useCallback(() => {
    get<Profile>("/api/me/profile")
      .then(setP)
      .catch((e) => setError(errorText(e, lang)));
    get<Alert[]>("/api/me/alerts").then(setAlerts).catch(() => {});
    get<History>("/api/me/history").then(setHistory).catch(() => {});
    get<CertificateRow[]>("/api/me/certificates").then(setCerts).catch(() => {});
  }, [lang]);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      get<Alert[]>("/api/me/alerts").then(setAlerts).catch(() => {});
      get<History>("/api/me/history").then(setHistory).catch(() => {});
    }, 15_000);
    return () => clearInterval(timer);
  }, [load]);

  const shareFreshLocation = useCallback((silent = false) => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      if (!silent) setError(tx("This browser cannot share location.", "এই ব্রাউজার লোকেশন শেয়ার করতে পারে না।"));
      return;
    }
    if (!silent) setLocBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        post("/api/me/current-location", { lat: pos.coords.latitude, lng: pos.coords.longitude })
          .then(() => {
            if (!silent) {
              setNote(
                tx(
                  "Fresh location saved (rounded to ~200 m, valid for 6 hours).",
                  "নতুন লোকেশন সংরক্ষিত হয়েছে (প্রায় ২০০ মিটারে রাউন্ড করা, ৬ ঘণ্টা বৈধ)।",
                ),
              );
            }
            get<Profile>("/api/me/profile").then(setP).catch(() => {});
          })
          .catch((e) => { if (!silent) setError(errorText(e, lang)); })
          .finally(() => { if (!silent) setLocBusy(false); });
      },
      () => {
        if (!silent) {
          setError(
            tx(
              "Location permission was denied. Your saved home area will be used instead.",
              "লোকেশনের অনুমতি দেওয়া হয়নি। সংরক্ষিত এলাকা ব্যবহার করা হবে।",
            ),
          );
          setLocBusy(false);
        }
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 5 * 60 * 1000 }
    );
  }, [lang, tx]);

  // Ask for fresh location each time the donor opens the dashboard.
  useEffect(() => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) return;
    let cancelled = false;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (cancelled) return;
        post("/api/me/current-location", { lat: pos.coords.latitude, lng: pos.coords.longitude })
          .then(() => {
            if (!cancelled) get<Profile>("/api/me/profile").then(setP).catch(() => {});
          })
          .catch(() => {});
      },
      () => {},
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 5 * 60 * 1000 }
    );
    return () => {
      cancelled = true;
    };
  }, []);

  async function save(body: object, done?: string) {
    setError("");
    setNote("");
    try {
      const updated = await post<Profile>("/api/me/settings", body);
      setP(updated);
      if (done) setNote(done);
    } catch (e) {
      setError(errorText(e, lang));
      throw e;
    }
  }

  if (error && !p) return <p className="error">{error}</p>;
  if (!p) {
    return (
      <div className="stack" role="status" aria-live="polite" style={{ marginTop: 24, minHeight: "56vh" }}>
        <span className="sr-only">{tx("Loading your profile", "আপনার প্রোফাইল লোড হচ্ছে")}</span>
        <div className="skeleton" style={{ height: 168 }} aria-hidden="true" />
        <div className="skeleton" style={{ height: 96 }} aria-hidden="true" />
        <div className="skeleton" style={{ height: 220 }} aria-hidden="true" />
      </div>
    );
  }

  const waitDays = daysUntil(p.next_eligible_date);
  const cooldownDays = p.sex === "female" ? 120 : 90;
  const waitingAlerts = alerts.filter((a) => a.response === "pending" && ["open", "searching"].includes(a.request_status));
  const answeredAlerts = alerts.filter((a) => a.response === "accepted" || a.response === "backup");
  const activeMissions = (history?.missions ?? []).filter((m) => !["completed", "cancelled", "failed_screening"].includes(m.status));
  const needsCheckIn = certs.filter((c) => !c.check_in_feeling);
  const eligibleOn = p.next_eligible_date ? dayMonth(p.next_eligible_date, lang) : tx("soon", "শিগগির");
  const canDonateFrom = dayMonth(p.can_donate_from ?? p.next_eligible_date, lang) || tx("soon", "শিগগির");

  return (
    <div className="stack" style={{ marginTop: 24 }}>
      {/* Solid obsidian donor identity anchor: group tile, name, verdict, language, availability */}
      <section className="dark-card" aria-labelledby="donor-identity">
        <div className="spread">
          <div style={{ display: "flex", alignItems: "center", gap: 16, minWidth: 0 }}>
            <div className="group-badge">{p.blood_group}</div>
            <div style={{ minWidth: 0 }}>
              <h2 id="donor-identity">{p.full_name}</h2>
              <div style={{ marginTop: 8 }}>
                {waitDays ? (
                  <span className="pill-badge ochre">
                    {tx(
                      `Resting - ${waitDays} day${waitDays === 1 ? "" : "s"} left, eligible ${eligibleOn}`,
                      `বিশ্রাম - আর ${waitDays} দিন, যোগ্য হবেন ${eligibleOn}`,
                    )}
                  </span>
                ) : (
                  <span className="pill-badge emerald">{t.canDonate}</span>
                )}
              </div>
              <span className="small tabular" style={{ display: "block", marginTop: 8 }}>
                {tx(`${p.donations} donation${p.donations === 1 ? "" : "s"} recorded`, `${p.donations} বার রক্তদান নথিভুক্ত`)}
                {p.community ? ` - ${p.community}` : ""}
                {p.pickup_landmark ? ` - ${tx("Pickup", "পিকআপ")}: ${p.pickup_landmark}` : ""}
              </span>
            </div>
          </div>
          <button
            className="btn secondary"
            style={{ minHeight: 44, padding: "8px 16px" }}
            type="button"
            data-testid="donor-lang-toggle"
            lang={lang === "en" ? "bn" : "en"}
            aria-label={tx("Switch language", "ভাষা বদলান")}
            onClick={toggleLang}
          >
            {lang === "en" ? "বাংলা" : "English"}
          </button>
        </div>

        {/* Verdict-only deferral notices: no disease name is ever stored or shown */}
        {p.health_verdict === "wait" && (
          <div style={{ marginTop: 16, paddingTop: 16, borderTop: "1px solid rgba(255, 255, 255, 0.14)" }} role="status">
            <span className="pill-badge ochre">{tx("Temporary rest period", "সাময়িক বিশ্রাম")}</span>
            <p className="small" style={{ marginTop: 8 }}>
              {tx("You can donate again from", "আবার রক্ত দিতে পারবেন")}{" "}
              <strong className="tabular" style={{ color: "#ffffff" }}>{canDonateFrom}</strong>.
              {" "}{tx("You will not receive active alerts until then.", "তার আগে নতুন অ্যালার্ট পাবেন না।")}
            </p>
          </div>
        )}
        {p.health_verdict === "cannot" && (
          <div style={{ marginTop: 16, paddingTop: 16, borderTop: "1px solid rgba(255, 255, 255, 0.14)" }} role="status">
            <span className="pill-badge crimson">{tx("Paused by the health gate", "স্বাস্থ্য যাচাইয়ে সাময়িক বন্ধ")}</span>
            <p className="small" style={{ marginTop: 8 }}>
              {tx(
                "Please speak with the blood bank doctor. Our automated check paused donation requests to protect your health, and only a doctor can confirm eligibility in person.",
                "ব্লাড ব্যাংকের ডাক্তারের সঙ্গে কথা বলুন। আপনার স্বাস্থ্য রক্ষায় স্বয়ংক্রিয় যাচাই রক্তদানের অনুরোধ সাময়িক বন্ধ রেখেছে, শুধু ডাক্তারই সরাসরি যোগ্যতা নিশ্চিত করতে পারেন।",
              )}
            </p>
          </div>
        )}

        <label
          className="switch"
          style={{ marginTop: 16, paddingTop: 16, borderTop: "1px solid rgba(255, 255, 255, 0.14)" }}
        >
          <span>
            <b>{t.availableTitle}</b>
            <span className="small" style={{ display: "block" }}>{p.is_available ? t.availableOn : t.availableOff}</span>
          </span>
          <input type="checkbox" checked={p.is_available} onChange={(e) => save({ is_available: e.target.checked }).catch(() => {})} />
          <span className="track" />
        </label>
      </section>

      {/* Four borderless tonal KPI tiles: the donor's own limits, tabular numerals */}
      <section aria-label={tx("Your alert limits", "আপনার অ্যালার্ট সীমা")}>
        <div className="kpi-strip">
          <div className="kpi-cell">
            <span className="kpi-label">{t.quietHours}</span>
            <span className="kpi-value" style={{ fontSize: "1.1rem" }}>{p.quiet_hours || tx("Off", "বন্ধ")}</span>
          </div>
          <div className="kpi-cell">
            <span className="kpi-label">{t.maxKm}</span>
            <span className="kpi-value">{Number(p.max_km)} km</span>
          </div>
          <div className="kpi-cell">
            <span className="kpi-label">{t.perWeek}</span>
            <span className="kpi-value">{p.alerts_per_week}</span>
          </div>
          <div className="kpi-cell">
            <span className="kpi-label">{t.cooldown}</span>
            <span className="kpi-value">{cooldownDays}d</span>
          </div>
        </div>

        <div className="spread" style={{ marginTop: 12 }}>
          <span className="small tabular">
            {p.current_location_at
              ? tx(
                  `Fresh location updated ${when(p.current_location_at, lang)} - rounded to ~200 m, expires in 6 hours.`,
                  `নতুন লোকেশন ${when(p.current_location_at, lang)} আপডেট হয়েছে - প্রায় ২০০ মিটারে রাউন্ড করা, ৬ ঘণ্টা বৈধ।`,
                )
              : tx("No fresh location yet - alerts use your saved home area.", "এখনো নতুন লোকেশন নেই - সংরক্ষিত এলাকা থেকেই অ্যালার্ট আসবে।")}
          </span>
          <button className="btn ghost sm" type="button" disabled={locBusy} onClick={() => shareFreshLocation(false)}>
            {locBusy
              ? tx("Updating...", "আপডেট হচ্ছে...")
              : p.current_location_at
                ? tx("Refresh location", "লোকেশন রিফ্রেশ")
                : tx("Share fresh location", "নতুন লোকেশন শেয়ার করুন")}
          </button>
        </div>
      </section>

      {!p.web_push && <PushPrompt onOn={load} />}

      {/* Next-day care check-in prompt when pending */}
      {needsCheckIn.length > 0 && (
        <CheckInBanner cert={needsCheckIn[0]} onDone={load} />
      )}

      {note && <p className="notice ok" role="status">{note}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {/* Complete ARIA tab pattern: a screen reader used to hear "tab 2 of 4" and find no panel to
          move to (audit 10C P1-7). Each tab now names its panel, only the selected tab is in the tab
          order, and Left/Right/Home/End move between them. */}
      <div className="tabs" role="tablist" aria-label={tx("Donor dashboard", "ডোনার ড্যাশবোর্ড")} style={{ marginTop: 4, marginBottom: 0, flexWrap: "wrap", overflowX: "visible", maxWidth: "100%" }}>
        {TAB_ORDER.map((key, index) => (
          <button
            key={key}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            type="button"
            role="tab"
            id={`donor-tab-${key}`}
            aria-controls={`donor-panel-${key}`}
            aria-selected={tab === key}
            tabIndex={tab === key ? 0 : -1}
            className={tab === key ? "on" : ""}
            style={{ minHeight: 44 }}
            onClick={() => setTab(key)}
            onKeyDown={(e) => onTabKeyDown(e, index)}
          >
            {t[key]}
            {key === "requests" && waitingAlerts.length > 0 && <span className="count">{waitingAlerts.length}</span>}
          </button>
        ))}
      </div>

      {tab === "requests" && (
        <div className="stack" role="tabpanel" id="donor-panel-requests" aria-labelledby="donor-tab-requests">
          <section aria-labelledby="donor-missions">
            <div className="spread">
              <h2 id="donor-missions">{t.activeMissions}</h2>
              {!p.is_available && <span className="pill-badge ochre">{tx("New alerts paused", "নতুন অ্যালার্ট বন্ধ")}</span>}
            </div>
            {activeMissions.length === 0 && answeredAlerts.length === 0 ? (
              <p className="small" style={{ marginTop: 8 }}>
                {tx(
                  "Nothing is running right now. Accepted missions and their rider stage appear here, even while new alerts are paused.",
                  "এখন কোনো মিশন চলছে না। রাজি হওয়া মিশন ও রাইডারের অবস্থা এখানে দেখা যাবে, নতুন অ্যালার্ট বন্ধ থাকলেও।",
                )}
              </p>
            ) : (
              <ul className="divider-list" style={{ marginTop: 4 }}>
                {answeredAlerts.map((a) => {
                  const matchingMission = activeMissions.find((m) => m.hospital === a.hospital && m.blood_group === a.blood_group);
                  const [mLabel, mTone] = pick(
                    matchingMission ? MISSION_LABEL[matchingMission.status] : ANSWER[a.response],
                    lang,
                  );
                  return (
                    <li key={`ans-${a.request_id}`} className="spread">
                      <span className="row nowrap">
                        <span className="group-badge sm">{a.blood_group}</span>
                        <span>
                          <b>{a.hospital}</b>
                          <span className="small tabular" style={{ display: "block" }}>
                            {a.distance_km} km - {enumLabel("urgency", a.urgency, lang)} - {when(a.sent_at, lang)}
                          </span>
                        </span>
                      </span>
                      <span className="row">
                        <span className={`pill-badge ${mTone}`}>{mLabel}</span>
                        <Link className="btn sm" href={`/alert/${a.request_id}`}>{tx("Open mission", "মিশন খুলুন")}</Link>
                      </span>
                    </li>
                  );
                })}
                {answeredAlerts.length === 0 && activeMissions.map((m) => {
                  const [mLabel, mTone] = pick(MISSION_LABEL[m.status], lang);
                  return (
                    <li key={`mis-${m.mission_id}`} className="spread">
                      <span className="row nowrap">
                        <span className="group-badge sm">{m.blood_group}</span>
                        <span>
                          <b>{m.hospital}</b>
                          <span className="small tabular" style={{ display: "block" }}>
                            {tx(`Mission #${m.mission_id}`, `মিশন #${m.mission_id}`)} - {when(m.created_at, lang)}
                          </span>
                        </span>
                      </span>
                      <span className={`pill-badge ${mTone}`}>{mLabel}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <Alerts alerts={alerts} />
        </div>
      )}

      {tab === "history" && (
        <div role="tabpanel" id="donor-panel-history" aria-labelledby="donor-tab-history">
          <HistoryTab history={history} certs={certs} onChange={load} />
        </div>
      )}
      {tab === "health" && (
        <div role="tabpanel" id="donor-panel-health" aria-labelledby="donor-tab-health">
          <HealthGate p={p} onNote={setNote} />
        </div>
      )}
      {tab === "settings" && (
        <div role="tabpanel" id="donor-panel-settings" aria-labelledby="donor-tab-settings">
          <Settings
            key={`${p.pickup_landmark ?? ""}:${p.community_id ?? ""}:${p.web_push}`}
            p={p}
            save={save}
            onSignOut={onSignOut}
            onNote={setNote}
            onError={setError}
            onChanged={load}
          />
        </div>
      )}
    </div>
  );
}

function CheckInBanner({ cert, onDone }: { cert: CertificateRow; onDone: () => void }) {
  const { lang, tx } = useLang();
  const donatedOn = dayMonth(cert.donated_on, lang);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function submit(feeling: "fine" | "unwell") {
    setBusy(true);
    setMsg("");
    try {
      await post(`/api/me/check-in/${cert.donation_id}`, { feeling });
      setMsg(
        feeling === "unwell"
          ? tx("Thank you. Our ops team will call you shortly to check on you.", "ধন্যবাদ। আমাদের অপস টিম কিছুক্ষণের মধ্যেই আপনাকে ফোন করে খোঁজ নেবে।")
          : tx("Glad to hear you are feeling well. Thank you for donating.", "ভালো আছেন জেনে ভালো লাগল। রক্ত দেওয়ার জন্য ধন্যবাদ।")
      );
      onDone();
    } catch (e) {
      setMsg(errorText(e, lang));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="banner cobalt">
      <div>
        <b>{tx(`Next-day check-in: ${cert.hospital}`, `পরদিনের খোঁজ: ${cert.hospital}`)}</b>
        <span className="small tabular" style={{ display: "block" }}>
          {tx(
            `How are you feeling after your donation on ${donatedOn}?`,
            `${donatedOn} রক্তদানের পর এখন কেমন আছেন?`,
          )}
        </span>
        {msg && <span className="small" style={{ display: "block", marginTop: 4 }}>{msg}</span>}
      </div>
      <div className="row">
        <button className="btn sm" type="button" disabled={busy} onClick={() => submit("fine")}>{tx("Fine", "ভালো আছি")}</button>
        <button className="btn red sm" type="button" disabled={busy} onClick={() => submit("unwell")}>{tx("Unwell", "শরীর খারাপ")}</button>
      </div>
    </div>
  );
}

/** One sentence a donor can act on, in their own language, for every outcome of the toggle. */
function pushNote(r: PushResult, tx: (en: string, bn: string) => string): string {
  switch (r.code) {
    case "ok":
      return tx("Browser notifications are on for this browser.", "এই ব্রাউজারে নোটিফিকেশন চালু হয়েছে।");
    case "off":
      return tx("Browser notifications are off for this browser.", "এই ব্রাউজারে নোটিফিকেশন বন্ধ হয়েছে।");
    case "insecure":
      return tx("Notifications need a secure (https) address.", "নোটিফিকেশনের জন্য নিরাপদ (https) ঠিকানা দরকার।");
    case "unsupported":
      return tx(
        "This browser cannot show notifications. Use the Android app or Telegram.",
        "এই ব্রাউজারে নোটিফিকেশন দেখানো যায় না। অ্যান্ড্রয়েড অ্যাপ বা টেলিগ্রাম ব্যবহার করুন।",
      );
    case "denied":
      return tx(
        "Notifications are blocked. Allow notifications in the browser's site settings.",
        "নোটিফিকেশন বন্ধ আছে। ব্রাউজারের সাইট সেটিংসে নোটিফিকেশনের অনুমতি দিন।",
      );
    case "unconfigured":
      return tx("Browser notifications are not set up on this server.", "এই সার্ভারে ব্রাউজার নোটিফিকেশন চালু করা হয়নি।");
    case "off_failed":
      return tx("Could not turn browser notifications off.", "ব্রাউজার নোটিফিকেশন বন্ধ করা যায়নি।");
    default:
      return tx(
        `This browser would not subscribe${r.detail ? `: ${r.detail}` : "."}`,
        `এই ব্রাউজার সাবস্ক্রাইব করেনি${r.detail ? `: ${r.detail}` : "।"}`,
      );
  }
}

function PushPrompt({ onOn }: { onOn: () => void }) {
  const { tx } = useLang();
  const [msg, setMsg] = useState("");
  return (
    <div className="banner ochre">
      <div>
        <b>{tx("Turn on browser notifications", "ব্রাউজার নোটিফিকেশন চালু করুন")}</b>
        <span className="small" style={{ display: "block" }}>
          {tx("Hear about nearby requests even when this page is closed.", "এই পেজ বন্ধ থাকলেও আশেপাশের অনুরোধের খবর পাবেন।")}
        </span>
        {msg && <p className="small" style={{ marginTop: 6 }}>{msg}</p>}
      </div>
      <button
        className="btn sm"
        type="button"
        onClick={async () => {
          const r = await enablePush();
          setMsg(pushNote(r, tx));
          if (r.ok) onOn();
        }}
      >
        {tx("Turn on", "চালু করুন")}
      </button>
    </div>
  );
}

function BrowserPush({ p, onChanged }: { p: Profile; onChanged: () => void }) {
  const { tx } = useLang();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const on = p.web_push;

  async function toggle() {
    setBusy(true);
    setMsg("");
    const result = on ? await disablePush() : await enablePush();
    setMsg(pushNote(result, tx));
    if (result.ok) onChanged();
    setBusy(false);
  }

  return (
    <li className="spread" style={{ alignItems: "flex-start", gap: 12 }}>
      <span style={{ minWidth: 0 }}>
        <b>{tx("Browser notifications", "ব্রাউজার নোটিফিকেশন")}</b>
        <span className="small" style={{ display: "block" }}>
          {on
            ? tx("This browser shows a notification for a nearby request.", "কাছের অনুরোধ এলে এই ব্রাউজারে নোটিফিকেশন আসবে।")
            : tx("Get a notification in this browser, even with the tab closed.", "ট্যাব বন্ধ থাকলেও এই ব্রাউজারে নোটিফিকেশন পাবেন।")}
        </span>
        {msg && <span className="small" style={{ display: "block", marginTop: 4 }}>{msg}</span>}
      </span>
      <span className="row nowrap">
        <span className={`pill-badge ${on ? "emerald" : ""}`}>{on ? tx("On", "চালু") : tx("Off", "বন্ধ")}</span>
        <button
          className={`btn sm ${on ? "ghost" : ""}`}
          type="button"
          disabled={busy}
          onClick={toggle}
        >
          {busy
            ? tx("Working...", "চলছে...")
            : on
              ? tx("Turn off", "বন্ধ করুন")
              : tx("Turn on notifications", "নোটিফিকেশন চালু করুন")}
        </button>
      </span>
    </li>
  );
}

function Alerts({ alerts }: { alerts: Alert[] }) {
  const { lang, tx } = useLang();
  if (alerts.length === 0) {
    return (
      <section aria-labelledby="donor-alerts">
        <h2 id="donor-alerts">{tx("Requests for you", "আপনার জন্য অনুরোধ")}</h2>
        <p className="small" style={{ marginTop: 8 }}>
          {tx(
            "No requests yet. When a hospital near you needs your blood group, it appears here and on your phone.",
            "এখনো কোনো অনুরোধ নেই। কাছের কোনো হাসপাতালে আপনার গ্রুপের রক্ত দরকার হলে এখানে ও ফোনে জানানো হবে।",
          )}
        </p>
      </section>
    );
  }
  return (
    <section aria-labelledby="donor-alerts">
      <div className="spread">
        <h2 id="donor-alerts">{tx("Requests for you", "আপনার জন্য অনুরোধ")}</h2>
        <span className="pill-badge">{tx(`${alerts.length} total`, `মোট ${alerts.length}`)}</span>
      </div>
      <ul className="divider-list" style={{ marginTop: 4 }}>
        {alerts.map((a) => {
          const closed = !["open", "searching"].includes(a.request_status);
          const [label, tone] = closed && a.response === "pending"
            ? [tx("Closed", "বন্ধ"), ""]
            : pick(ANSWER[a.response], lang);
          return (
            <li key={a.request_id} className="spread">
              <span className="row nowrap">
                <span className="group-badge sm">{a.blood_group}</span>
                <span>
                  <b>{a.hospital}</b>
                  <span className="small tabular" style={{ display: "block" }}>
                    {tx(`${a.distance_km} km from you`, `আপনার থেকে ${a.distance_km} কিমি`)} - {enumLabel("urgency", a.urgency, lang)} - {when(a.sent_at, lang)}
                  </span>
                </span>
              </span>
              <span className="row">
                <span className={`pill-badge ${tone}`}>{label}</span>
                <Link
                  className={`btn sm ${a.response === "pending" && !closed ? "red" : "ghost"}`}
                  href={`/alert/${a.request_id}`}
                >
                  {a.response === "pending" && !closed ? tx("Answer", "উত্তর দিন") : tx("View", "দেখুন")}
                </Link>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function HistoryTab({ history, certs, onChange }: {
  history: History | null;
  certs: CertificateRow[];
  onChange: () => void;
}) {
  const { lang, tx } = useLang();
  const [date, setDate] = useState("");
  const [msg, setMsg] = useState("");
  const [checkInMsg, setCheckInMsg] = useState("");

  async function report(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    try {
      await post("/api/me/donations", { donated_on: date });
      setMsg(tx("Saved. Your recovery rest window starts from that date.", "সংরক্ষিত হয়েছে। ওই তারিখ থেকেই আপনার বিশ্রামের সময় গণনা হবে।"));
      setDate("");
      onChange();
    } catch (err) {
      setMsg(errorText(err, lang));
    }
  }

  async function sendCheckIn(donationId: number, feeling: "fine" | "unwell") {
    setCheckInMsg("");
    try {
      await post(`/api/me/check-in/${donationId}`, { feeling });
      setCheckInMsg(
        feeling === "unwell"
          ? tx("Recorded. Our ops team will reach out to you by phone.", "জমা হয়েছে। আমাদের অপস টিম ফোনে যোগাযোগ করবে।")
          : tx("Recorded. Thank you for checking in.", "জমা হয়েছে। খোঁজ নেওয়ার জন্য ধন্যবাদ।")
      );
      onChange();
    } catch (err) {
      setCheckInMsg(errorText(err, lang));
    }
  }

  return (
    <div className="stack">
      <section className="card">
        <h2>{tx("Donations & certificates", "রক্তদান ও সনদ")}</h2>
        {checkInMsg && <p className="notice ok" style={{ marginTop: 10 }}>{checkInMsg}</p>}
        {history && history.donations.length === 0 && (
          <p className="small" style={{ marginTop: 8 }}>{tx("None recorded yet.", "এখনো কিছু নথিভুক্ত হয়নি।")}</p>
        )}
        <ul className="divider-list" style={{ marginTop: 12 }}>
          {history?.donations.map((d) => {
            const cert = certs.find((c) => c.donation_id === d.donation_id);
            return (
              <li key={d.donation_id} className="spread">
                <span>
                  <b className="tabular">
                    {dayMonthYear(d.donated_on, lang)}
                  </b>
                  <span className="small" style={{ display: "block" }}>
                    {d.source === "bloodride"
                      ? tx(`Through BloodRide - ${d.hospital}`, `BloodRide-এর মাধ্যমে - ${d.hospital}`)
                      : tx("Reported by you", "আপনি নিজে জানিয়েছেন")}
                    {cert?.check_in_feeling
                      ? ` - ${tx("Check-in", "খোঁজ")}: ${cert.check_in_feeling === "unwell" ? tx("unwell", "শরীর খারাপ") : tx("fine", "ভালো")}`
                      : ""}
                  </span>
                </span>
                {d.source === "bloodride" && (
                  <span className="row">
                    {cert && !cert.check_in_feeling && (
                      <>
                        <button className="btn ghost sm" type="button" onClick={() => sendCheckIn(d.donation_id, "fine")}>{tx("Fine", "ভালো আছি")}</button>
                        <button className="btn red sm" type="button" onClick={() => sendCheckIn(d.donation_id, "unwell")}>{tx("Unwell", "শরীর খারাপ")}</button>
                      </>
                    )}
                    <a className="btn ghost sm" href={`/certificate/${d.donation_id}`}>{tx("Certificate", "সনদ")}</a>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <form className="card" onSubmit={report}>
        <h2>{tx("Donated somewhere else?", "অন্য কোথাও রক্ত দিয়েছেন?")}</h2>
        <p className="small" style={{ marginTop: 4 }}>
          {tx(
            "Tell us the date so we do not alert you during your 90-day (male) or 120-day (female) rest period.",
            "তারিখটি জানান, যাতে ৯০ দিনের (পুরুষ) বা ১২০ দিনের (মহিলা) বিশ্রামের সময় আমরা অ্যালার্ট না পাঠাই।",
          )}
        </p>
        <div className="row" style={{ marginTop: 14 }}>
          <input
            className="input tabular"
            style={{ flex: "1 1 200px" }}
            type="date"
            required
            value={date}
            max={new Date().toISOString().slice(0, 10)}
            onChange={(e) => setDate(e.target.value)}
          />
          <button className="btn" type="submit">{tx("Save", "সংরক্ষণ")}</button>
        </div>
        {msg && <p className="small" style={{ marginTop: 10 }}>{msg}</p>}
      </form>
    </div>
  );
}

function HealthGate({ p, onNote }: { p: Profile; onNote: (s: string) => void }) {
  const { lang, tx } = useLang();
  const [questions, setQuestions] = useState<{ q_key: string; question: string }[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    get<{ q_key: string; question: string }[]>("/api/health/questions").then(setQuestions).catch(() => {});
  }, []);

  const verdictTone =
    p.health_verdict === "can_donate" ? "emerald" : p.health_verdict === "wait" ? "ochre" : p.health_verdict === "cannot" ? "crimson" : "";
  const verdictLabel =
    p.health_verdict === "can_donate"
      ? tx("Can donate", "রক্ত দিতে পারবেন")
      : p.health_verdict === "wait"
        ? tx("Temporary rest", "সাময়িক বিশ্রাম")
        : p.health_verdict === "cannot"
          ? tx("Doctor review", "ডাক্তারের পরামর্শ")
          : tx("Not answered", "উত্তর দেওয়া হয়নি");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await post("/api/me/health", { yes: answers });
      setAnswers([]);
      onNote(tx("Thank you. Your readiness verdict is updated.", "ধন্যবাদ। আপনার প্রস্তুতির ফলাফল আপডেট হয়েছে।"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack" aria-labelledby="donor-health">
      <div className="spread">
        <h2 id="donor-health">{tx("Health readiness", "স্বাস্থ্য প্রস্তুতি")}</h2>
        <span className={`pill-badge ${verdictTone}`}>{verdictLabel}</span>
      </div>
      <p className="small">
        {p.health_verdict === "can_donate"
          ? tx("You can donate today.", "আপনি আজ রক্ত দিতে পারবেন।")
          : p.health_verdict === "wait"
          ? tx(
              `Temporary rest: you can donate from ${p.can_donate_from ?? p.next_eligible_date ?? "soon"}.`,
              `সাময়িক বিশ্রাম: ${p.can_donate_from ?? p.next_eligible_date ?? "শিগগির"} থেকে রক্ত দিতে পারবেন।`,
            )
          : p.health_verdict === "cannot"
          ? tx("Please talk to the blood bank doctor before donating.", "রক্ত দেওয়ার আগে ব্লাড ব্যাংকের ডাক্তারের সঙ্গে কথা বলুন।")
          : tx("Please answer the health questions.", "স্বাস্থ্য সংক্রান্ত প্রশ্নগুলোর উত্তর দিন।")}
      </p>
      <p className="small">
        {tx(
          "Tick anything that is true today. Your individual answers are never stored: only the readiness verdict above is kept.",
          "আজ যেগুলো সত্য সেগুলোতে টিক দিন। আপনার আলাদা উত্তর কখনো সংরক্ষণ করা হয় না: শুধু উপরের ফলাফলটিই রাখা হয়।",
        )}
      </p>
      <form className="stack" onSubmit={submit}>
        <ul className="divider-list">
          {questions.map((q) => (
            <li key={q.q_key}>
              <label className="check">
                <input
                  type="checkbox"
                  checked={answers.includes(q.q_key)}
                  onChange={(e) => setAnswers(e.target.checked ? [...answers, q.q_key] : answers.filter((k) => k !== q.q_key))}
                />
                {/* The screening questions arrive from the database in English; a donor answering
                    an HIV and hepatitis questionnaire must read it in the language they chose. */}
                <span className="small">{healthQuestion(q.q_key, q.question, lang)}</span>
              </label>
            </li>
          ))}
        </ul>
        <div className="row">
          <button className="btn" type="submit" disabled={busy}>
            {busy ? tx("Saving...", "সংরক্ষণ হচ্ছে...") : tx("Save my answers", "উত্তর সংরক্ষণ করুন")}
          </button>
          <span className="small">{tx("Used once, then discarded.", "একবার ব্যবহারের পর মুছে যাবে।")}</span>
        </div>
      </form>
    </section>
  );
}

function Settings({ p, save, onSignOut, onNote, onError, onChanged }: {
  p: Profile;
  save: (b: object, done?: string) => Promise<void>;
  onSignOut: () => void;
  onNote: (s: string) => void;
  onError: (s: string) => void;
  onChanged: () => void;
}) {
  const { lang, tx, setLang } = useLang();
  const t = COPY[lang];
  const [communities, setCommunities] = useState<Community[]>([]);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [tg, setTg] = useState<{ enabled: boolean; link: string | null } | null>(null);

  const [landmark, setLandmark] = useState(p.pickup_landmark ?? "");
  const [circleChoice, setCircleChoice] = useState(p.community_id ? String(p.community_id) : "");
  const [inviteCode, setInviteCode] = useState("");
  const [circleError, setCircleError] = useState("");
  const [circleBusy, setCircleBusy] = useState(false);

  useEffect(() => {
    get<Community[]>("/api/communities").then(setCommunities).catch(() => {});
    get<{ enabled: boolean; link: string | null }>("/api/me/telegram").then(setTg).catch(() => {});
  }, []);

  async function moveHome(s: Spot) {
    setSpot(s);
    await post("/api/me/location", { lat: s.lat, lng: s.lng });
    onNote(tx(`Home area set to ${s.label}.`, `আপনার এলাকা ${s.label} হিসাবে সেট হয়েছে।`));
  }

  const chosenCircle = communities.find((c) => String(c.community_id) === circleChoice);
  const requiresInvite = Boolean(chosenCircle && chosenCircle.join_policy !== "open" && chosenCircle.community_id !== p.community_id);

  async function joinCircle(e: React.FormEvent) {
    e.preventDefault();
    setCircleError("");
    if (!circleChoice && !inviteCode.trim()) {
      await save({ clear_community: true }, tx("Left your previous circle.", "আগের সার্কেল থেকে বের হয়েছেন।")).catch(() => {});
      return;
    }
    if (requiresInvite && !inviteCode.trim()) {
      setCircleError(tx("Enter a valid invite code to join this circle.", "এই সার্কেলে যোগ দিতে বৈধ ইনভাইট কোড দিন।"));
      return;
    }
    setCircleBusy(true);
    try {
      const body: Record<string, unknown> = {};
      if (circleChoice) body.community_id = Number(circleChoice);
      if (inviteCode.trim()) body.invite_code = inviteCode.trim().toUpperCase();
      await save(body, tx("Circle membership updated.", "সার্কেল সদস্যপদ আপডেট হয়েছে।"));
      setInviteCode("");
    } catch (err) {
      if (err instanceof ApiError && err.code === "invite_bad") {
        setCircleError(tx("That invite code is invalid, expired, or has no uses left.", "এই ইনভাইট কোডটি ভুল, মেয়াদোত্তীর্ণ বা ব্যবহার শেষ।"));
      } else {
        setCircleError(errorText(err, lang));
      }
    } finally {
      setCircleBusy(false);
    }
  }

  return (
    <div className="stack">
      <section className="card stack">
        <h2>{tx("Donor profile & recovery window", "ডোনার প্রোফাইল ও বিশ্রামের সময়")}</h2>
        <div className="field" style={{ marginTop: 0 }}>
          <span>{tx("Biological sex (sets mandatory recovery interval)", "শারীরিক লিঙ্গ (বাধ্যতামূলক বিশ্রাম নির্ধারণ করে)")}</span>
          <div className="seg-track" role="radiogroup" aria-label={tx("Biological sex", "শারীরিক লিঙ্গ")}>
            <button
              type="button"
              role="radio"
              aria-checked={p.sex === "male"}
              className={p.sex === "male" ? "seg-opt on" : "seg-opt"}
              onClick={() =>
                save(
                  { sex: "male" },
                  tx("Updated to the 90-day male recovery interval.", "৯০ দিনের পুরুষ বিশ্রামের সময় নির্ধারণ হয়েছে।"),
                ).catch(() => {})
              }
            >
              {tx("Male - 90d", "পুরুষ - ৯০ দিন")}
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={p.sex === "female"}
              className={p.sex === "female" ? "seg-opt on" : "seg-opt"}
              onClick={() =>
                save(
                  { sex: "female" },
                  tx("Updated to the 120-day female recovery interval.", "১২০ দিনের মহিলা বিশ্রামের সময় নির্ধারণ হয়েছে।"),
                ).catch(() => {})
              }
            >
              {tx("Female - 120d", "মহিলা - ১২০ দিন")}
            </button>
          </div>
          <span className="hint">{tx("Enforced in the database so you are never asked to donate too soon.", "ডেটাবেজেই এই নিয়ম বাঁধা, তাই নির্ধারিত সময়ের আগে কেউ আপনাকে রক্ত দিতে বলবে না।")}</span>
        </div>

        <label className="field" style={{ marginTop: 0 }}>
          <span>{tx("Pickup landmark", "পিকআপের চিহ্ন")}</span>
          <div className="row">
            <input
              className="input"
              style={{ flex: "1 1 220px" }}
              maxLength={120}
              value={landmark}
              placeholder={tx("e.g. DU Curzon Hall Gate 2, or nearest mosque", "যেমন: ঢাবি কার্জন হল গেট ২, বা নিকটতম মসজিদ")}
              onChange={(e) => setLandmark(e.target.value)}
            />
            <button
              className="btn sm"
              type="button"
              onClick={() =>
                save(
                  { pickup_landmark: landmark },
                  tx("Pickup landmark saved.", "পিকআপের চিহ্ন সংরক্ষিত হয়েছে।"),
                ).catch((e) => onError(errorText(e, lang)))
              }
            >
              {tx("Save", "সংরক্ষণ")}
            </button>
          </div>
          <span className="hint">{tx("Shown only to your assigned rider during pickup so they can find you easily on Dhaka streets.", "শুধু পিকআপের সময় আপনার নির্ধারিত রাইডার এটি দেখবেন, যাতে ঢাকার রাস্তায় আপনাকে সহজে খুঁজে পান।")}</span>
        </label>
      </section>

      <section className="card stack">
        <h2>{t.limitsTitle}</h2>
        <p className="small">{t.limitsLead}</p>
        <label className="field" style={{ marginTop: 0 }}>
          <span>{t.language}</span>
          <select className="input" value={lang} onChange={(e) => setLang(e.target.value as "en" | "bn")}>
            <option value="en">English</option>
            <option value="bn">বাংলা (Bangla)</option>
          </select>
        </label>
        <label className="field" style={{ marginTop: 0 }}>
          <span>{t.quietHours}</span>
          <input
            className="input tabular"
            defaultValue={p.quiet_hours ?? ""}
            placeholder="22:00-07:00"
            onBlur={(e) => save({ quiet_hours: e.target.value.trim() }, tx("Quiet hours saved.", "নিরব সময় সংরক্ষিত হয়েছে।")).catch(() => {})}
          />
          <span className="hint">{t.quietHint}</span>
        </label>
        <label className="field" style={{ marginTop: 0 }}>
          <span>{t.maxKm}</span>
          <select
            className="input tabular"
            value={Number(p.max_km)}
            onChange={(e) => save({ max_km: Number(e.target.value) }, tx("Max travel distance saved.", "সর্বোচ্চ দূরত্ব সংরক্ষিত হয়েছে।")).catch(() => {})}
          >
            {[3, 5, 10, 15, 25, 40, 60].map((km) => <option key={km} value={km}>{km} km</option>)}
          </select>
        </label>
        <label className="field" style={{ marginTop: 0 }}>
          <span>{t.perWeek}</span>
          <select
            className="input tabular"
            value={p.alerts_per_week}
            onChange={(e) => save({ alerts_per_week: Number(e.target.value) }, tx("Weekly alert cap saved.", "সাপ্তাহিক অ্যালার্ট সীমা সংরক্ষিত হয়েছে।")).catch(() => {})}
          >
            {[1, 2, 3, 5, 10, 20].map((n) => <option key={n} value={n}>{tx(`${n} a week`, `সপ্তাহে ${n} বার`)}</option>)}
          </select>
        </label>
      </section>

      <section className="card stack">
        <h2>{tx("Location & proven circle", "লোকেশন ও যাচাই করা সার্কেল")}</h2>
        <LocationField value={spot} onChange={moveHome} />

        <form onSubmit={joinCircle} className="stack" style={{ paddingTop: 12, borderTop: "1px solid var(--border)" }}>
          <label className="field" style={{ marginTop: 0 }}>
            <span>{tx("Your circle", "আপনার সার্কেল")}</span>
            <select
              className="input"
              value={circleChoice}
              onChange={(e) => {
                setCircleChoice(e.target.value);
                setCircleError("");
              }}
            >
              <option value="">{tx("None (open area only)", "কোনোটি নয় (শুধু খোলা এলাকা)")}</option>
              {communities.map((c) => (
                <option key={c.community_id} value={c.community_id}>
                  {c.name} ({c.join_policy === "open" ? tx("Open area", "খোলা এলাকা") : tx("Invite required", "ইনভাইট লাগবে")})
                </option>
              ))}
            </select>
            <span className="hint">
              {tx(
                "Proven circles receive Round-0 community alerts first. Campus and private circles require a valid invite code.",
                "যাচাই করা সার্কেল আগে রাউন্ড ০ কমিউনিটি অ্যালার্ট পায়। ক্যাম্পাস ও ব্যক্তিগত সার্কেলে যোগ দিতে বৈধ ইনভাইট কোড লাগে।",
              )}
            </span>
          </label>
          <label className="field" style={{ marginTop: 0 }}>
            <span>
              {requiresInvite
                ? tx("Invite code (required for this circle)", "ইনভাইট কোড (এই সার্কেলের জন্য আবশ্যক)")
                : tx("Join by invite code (optional)", "ইনভাইট কোড দিয়ে যোগ দিন (ঐচ্ছিক)")}
            </span>
            <input
              className="input tabular"
              placeholder="JOIN-ABCD"
              value={inviteCode}
              onChange={(e) => {
                setInviteCode(e.target.value.toUpperCase());
                setCircleError("");
              }}
            />
          </label>
          {circleError && <p className="error" role="alert" style={{ marginTop: 0 }}>{circleError}</p>}
          <div className="row">
            <button className="btn sm" type="submit" disabled={circleBusy}>
              {circleBusy ? tx("Checking code...", "কোড যাচাই হচ্ছে...") : tx("Update circle", "সার্কেল আপডেট করুন")}
            </button>
          </div>
        </form>
      </section>

      <section className="card">
        <h2>{tx("Notifications", "নোটিফিকেশন")}</h2>
        <ul className="divider-list" style={{ marginTop: 12 }}>
          <BrowserPush p={p} onChanged={onChanged} />
          {tg?.enabled && (
            <li className="spread">
              <span>Telegram</span>
              {p.telegram ? (
                <span className="pill-badge emerald">{tx("On", "চালু")}</span>
              ) : (
                <a className="btn sm" href={tg.link ?? "#"} target="_blank" rel="noreferrer">{tx("Link Telegram", "Telegram যুক্ত করুন")}</a>
              )}
            </li>
          )}
        </ul>
      </section>

      <AccountSecurity headingLevel="h2" />

      <div className="spread">
        <span className="small tabular">{tx(`Signed in as ${p.phone}`, `সাইন ইন: ${p.phone}`)}</span>
        <button className="btn ghost sm" type="button" onClick={async () => { await post("/api/auth/logout"); onSignOut(); }}>
          {t.signOut}
        </button>
      </div>
    </div>
  );
}
