"use client";

import { useEffect, useState } from "react";
import SignIn from "@/components/sign-in";
import { get, GROUPS, post } from "@/lib/api";
import { errorText, healthQuestion, useLang } from "@/lib/i18n";
import LocationField, { type Spot } from "./location-field";

type Community = {
  community_id: number;
  name: string;
  kind: string;
  join_policy?: string;
  email_domain?: string | null;
};

// Fitted capsule order: the four positive groups first, then the four negative ones.
const CAPSULE_ORDER = ["O+", "A+", "B+", "AB+", "O-", "A-", "B-", "AB-"];
const GROUP_CHOICES = CAPSULE_ORDER.filter((g) => (GROUPS as readonly string[]).includes(g));

/** Signed out: sign up as a donor, or sign in. */
export default function Join({ onDone, next }: { onDone: () => void; next?: string | null }) {
  const { lang, tx } = useLang();
  const [mode, setMode] = useState<"join" | "signin">(next ? "signin" : "join");
  const [communities, setCommunities] = useState<Community[]>([]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [group, setGroup] = useState("");
  const [spot, setSpot] = useState<Spot | null>(null);
  const [circle, setCircle] = useState("");
  const [invite, setInvite] = useState("");
  const [questions, setQuestions] = useState<{ q_key: string; question: string }[]>([]);
  const [yes, setYes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    get<Community[]>("/api/communities").then(setCommunities).catch(() => {});
    get<{ q_key: string; question: string }[]>("/api/health/questions").then(setQuestions).catch(() => {});
  }, []);

  const selectedCircle = communities.find((c) => String(c.community_id) === circle);
  const needsInvite = Boolean(selectedCircle && selectedCircle.join_policy !== "open");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!group) return setError(tx("Choose your blood group.", "আপনার রক্তের গ্রুপ বেছে নিন।"));
    if (!spot) return setError(tx("Choose your area, or use your location.", "আপনার এলাকা বেছে নিন, অথবা লোকেশন ব্যবহার করুন।"));
    if (needsInvite && !invite.trim()) {
      return setError(
        tx(
          "This circle requires a valid invite code from a member or leader.",
          "এই সার্কেলে যোগ দিতে সদস্য বা লিডারের কাছ থেকে বৈধ ইনভাইট কোড লাগবে।",
        ),
      );
    }
    setBusy(true);
    try {
      await post("/api/auth/signup", {
        full_name: name,
        phone,
        password,
        blood_group: group,
        lat: spot.lat,
        lng: spot.lng,
        community_id: circle ? Number(circle) : null,
        invite_code: invite.trim() || null,
        health_yes: yes,
      });
      onDone();
    } catch (err) {
      setError(errorText(err, lang));
      setBusy(false);
    }
  }

  return (
    <section className="card" style={{ marginTop: 28 }} aria-labelledby="donor-join">
      <div className="tabs" role="tablist" aria-label={tx("Donor sign up or sign in", "ডোনার নিবন্ধন বা সাইন ইন")} style={{ marginTop: 0 }}>
        <button type="button" role="tab" aria-selected={mode === "join"} className={mode === "join" ? "on" : ""} onClick={() => setMode("join")}>
          {tx("Join as a donor", "ডোনার হিসেবে যোগ দিন")}
        </button>
        <button type="button" role="tab" aria-selected={mode === "signin"} className={mode === "signin" ? "on" : ""} onClick={() => setMode("signin")}>
          {tx("I have an account", "আমার অ্যাকাউন্ট আছে")}
        </button>
      </div>

      {next?.startsWith("/alert/") && (
        <p className="notice" role="status">
          {tx(
            "A blood request is waiting. Sign in and it opens right away.",
            "একটি রক্তের অনুরোধ অপেক্ষা করছে। সাইন ইন করলেই সেটি খুলে যাবে।",
          )}
        </p>
      )}

      {mode === "signin" ? (
        <SignIn
          onDone={onDone}
          hint={tx("Demo donor: 01800000001 - password bloodride123", "ডেমো ডোনার: 01800000001 - পাসওয়ার্ড bloodride123")}
        />
      ) : (
        <form onSubmit={submit}>
          <h2 id="donor-join">{tx("Your blood group", "আপনার রক্তের গ্রুপ")}</h2>
          <p className="small" style={{ marginTop: 2 }}>{tx("We only alert you for requests you can help with.", "শুধু যে অনুরোধে আপনি সাহায্য করতে পারবেন, সেখানেই অ্যালার্ট পাবেন।")}</p>
          <div className="capsules" role="radiogroup" aria-label={tx("Blood group", "রক্তের গ্রুপ")} style={{ marginTop: 12 }}>
            {GROUP_CHOICES.map((g) => (
              <label className="capsule" key={g}>
                <input type="radio" name="group" value={g} checked={group === g} onChange={() => setGroup(g)} />
                <span>{g}</span>
              </label>
            ))}
          </div>
          <div className="telemetry" aria-live="polite" style={{ marginTop: 12 }}>
            <span>
              {group
                ? tx(
                    `You will be alerted for ${group} requests inside your travel limit and outside your quiet hours.`,
                    `আপনার দূরত্বের সীমার ভেতরে ও নিরব সময়ের বাইরে ${group} অনুরোধের অ্যালার্ট পাবেন।`,
                  )
                : tx("Pick your group to see what alerts you would receive.", "গ্রুপ বেছে নিলে বুঝতে পারবেন কী ধরনের অ্যালার্ট আসবে।")}
            </span>
            <span className="tabular" style={{ fontWeight: 700 }}>
              {group ? tx("Alerts on", "অ্যালার্ট চালু") : tx("No alerts yet", "এখনো অ্যালার্ট নেই")}
            </span>
          </div>

          <div className="form-section">
            <h2>{tx("Where you are", "আপনি কোথায় আছেন")}</h2>
            <p>{tx("Alerts come from hospitals near this place.", "এই জায়গার কাছের হাসপাতাল থেকেই অ্যালার্ট আসবে।")}</p>
          </div>
          <LocationField value={spot} onChange={setSpot} />

          <label className="field">
            <span>{tx("Your circle (optional)", "আপনার সার্কেল (ঐচ্ছিক)")}</span>
            <select className="input" value={circle} onChange={(e) => setCircle(e.target.value)}>
              <option value="">{tx("None", "কোনোটি নয়")}</option>
              {communities.map((c) => (
                <option key={c.community_id} value={c.community_id}>
                  {c.name} ({c.join_policy === "open" ? tx("Open area", "খোলা এলাকা") : tx("Invite required", "ইনভাইট লাগবে")})
                </option>
              ))}
            </select>
            <span className="hint">{tx("Open area circles can be joined directly. Campus and alumni circles require an invite code.", "খোলা এলাকার সার্কেলে সরাসরি যোগ দেওয়া যায়। ক্যাম্পাস ও অ্যালামনাই সার্কেলে ইনভাইট কোড লাগে।")}</span>
          </label>
          <label className="field">
            <span>
              {needsInvite
                ? tx("Circle invite code (required)", "সার্কেল ইনভাইট কোড (আবশ্যক)")
                : tx("Invite code from a friend (optional)", "বন্ধুর কাছ থেকে ইনভাইট কোড (ঐচ্ছিক)")}
            </span>
            <input
              className="input tabular"
              placeholder="JOIN-ABCD"
              required={needsInvite}
              value={invite}
              onChange={(e) => setInvite(e.target.value.toUpperCase())}
            />
          </label>

          <div className="form-section">
            <h2>{tx("Your account", "আপনার অ্যাকাউন্ট")}</h2>
            <p>{tx("You sign in with your mobile number.", "মোবাইল নম্বর দিয়েই সাইন ইন করবেন।")}</p>
          </div>
          <label className="field">
            <span>{tx("Full name", "পুরো নাম")}</span>
            <input className="input" autoComplete="name" required minLength={2} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            <span>{tx("Mobile number", "মোবাইল নম্বর")}</span>
            <input className="input tabular" inputMode="tel" autoComplete="tel" placeholder="01712345678" required value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <label className="field">
            <span>{tx("Password", "পাসওয়ার্ড")}</span>
            <input className="input" type="password" autoComplete="new-password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />
            <span className="hint">{tx("At least 6 characters.", "কমপক্ষে ৬টি অক্ষর।")}</span>
          </label>

          <div className="form-section">
            <h2>{tx("Health readiness", "স্বাস্থ্য প্রস্তুতি")}</h2>
            <p>
              {tx(
                "Tick anything that is true today. Your answers are used once and never stored. Only the verdict (can donate, wait, or cannot) is kept.",
                "আজ যেগুলো সত্য সেগুলোতে টিক দিন। উত্তর একবার ব্যবহৃত হয়, কোথাও জমা থাকে না। শুধু ফলাফল (দিতে পারবেন, অপেক্ষা করুন, বা পারবেন না) রাখা হয়।",
              )}
            </p>
          </div>
          <ul className="divider-list">
            {questions.map((q) => (
              <li key={q.q_key}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={yes.includes(q.q_key)}
                    onChange={(e) => setYes(e.target.checked ? [...yes, q.q_key] : yes.filter((k) => k !== q.q_key))}
                  />
                  <span className="small">{healthQuestion(q.q_key, q.question, lang)}</span>
                </label>
              </li>
            ))}
          </ul>

          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn red lg block" style={{ marginTop: 24 }} disabled={busy}>
            {busy ? tx("Creating your account...", "অ্যাকাউন্ট তৈরি হচ্ছে...") : tx("Become a donor", "রক্তদাতা হয়ে উঠুন")}
          </button>
        </form>
      )}
    </section>
  );
}
