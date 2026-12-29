"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { daysUntil, get, getMe, post, when, type Me } from "@/lib/api";
import { enumLabel, errorText, useLang } from "@/lib/i18n";
import Join from "./join";
import AlertsList, { PushPrompt } from "./alerts-list";
import HealthGate from "./health-gate";
import HistoryTab, { CheckInBanner } from "./history-tab";
import SettingsTab from "./settings-tab";
import {
  ANSWER,
  COPY,
  MISSION_LABEL,
  pick,
  type Alert,
  type CertificateRow,
  type History,
  type Profile,
} from "./types";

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
  if (!me) return <Join onDone={loadMe} next={next} />;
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
  const eligibleOn = p.next_eligible_date ? when(p.next_eligible_date, lang, { dateOnly: true }) : tx("soon", "শিগগির");
  const canDonateFrom = when(p.can_donate_from ?? p.next_eligible_date, lang, { dateOnly: true }) || tx("soon", "শিগগির");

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
                  <span className="pill-badge ochre" style={{ whiteSpace: "normal" }}>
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
            <span className="kpi-value">{Number(p.max_km)} {tx("km", "কিমি")}</span>
          </div>
          <div className="kpi-cell">
            <span className="kpi-label">{t.perWeek}</span>
            <span className="kpi-value">{p.alerts_per_week}</span>
          </div>
          <div className="kpi-cell">
            <span className="kpi-label">{t.cooldown}</span>
            <span className="kpi-value">{cooldownDays} {tx("days", "দিন")}</span>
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
                            {a.distance_km} {tx("km", "কিমি")} - {enumLabel("urgency", a.urgency, lang)} - {when(a.sent_at, lang)}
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

          <AlertsList alerts={alerts} />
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
          <SettingsTab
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
