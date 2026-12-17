"use client";

import { useEffect, useState } from "react";
import AccountSecurity from "@/components/account-security";
import { ApiError, get, post } from "@/lib/api";
import { errorText, useLang } from "@/lib/i18n";
import { disablePush, enablePush, pushNote } from "@/lib/push";
import LocationField, { type Spot } from "./location-field";
import { COPY, type Community, type Profile } from "./types";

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

export default function SettingsTab({ p, save, onSignOut, onNote, onError, onChanged }: {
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
