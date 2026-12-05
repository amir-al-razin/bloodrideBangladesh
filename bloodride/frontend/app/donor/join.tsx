"use client";

import { useEffect, useState } from "react";
import SignIn from "@/components/sign-in";
import { get, GROUPS, post } from "@/lib/api";
import LocationField, { type Spot } from "./location-field";

type Community = { community_id: number; name: string; kind: string };

/** Signed out: sign up as a donor, or sign in. */
export default function Join({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<"join" | "signin">("join");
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

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!group) return setError("Choose your blood group.");
    if (!spot) return setError("Choose your area, or use your location.");
    setBusy(true);
    try {
      await post("/api/auth/signup", {
        full_name: name, phone, password, blood_group: group, lat: spot.lat, lng: spot.lng,
        community_id: circle ? Number(circle) : null, invite_code: invite || null, health_yes: yes,
      });
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ marginTop: 28 }}>
      <div className="tabs" style={{ marginTop: 0 }}>
        <button className={mode === "join" ? "on" : ""} onClick={() => setMode("join")}>Join as a donor</button>
        <button className={mode === "signin" ? "on" : ""} onClick={() => setMode("signin")}>I have an account</button>
      </div>

      {mode === "signin" ? (
        <SignIn onDone={onDone} hint="Demo donor: 01800000001 · password bloodride123" />
      ) : (
        <form onSubmit={submit}>
          <div className="form-section"><h3>Your blood group</h3><p>We only alert you for requests you can help with.</p></div>
          <div className="pills" role="radiogroup" aria-label="Blood group">
            {GROUPS.map((g) => (
              <label className="pill blood" key={g}>
                <input type="radio" name="group" value={g} checked={group === g} onChange={() => setGroup(g)} />
                <span>{g}</span>
              </label>
            ))}
          </div>

          <div className="form-section"><h3>Where you are</h3><p>Alerts come from hospitals near this place.</p></div>
          <LocationField value={spot} onChange={setSpot} />
          <label className="field">
            <span>Your circle (optional)</span>
            <select className="input" value={circle} onChange={(e) => setCircle(e.target.value)}>
              <option value="">None</option>
              {communities.map((c) => <option key={c.community_id} value={c.community_id}>{c.name} ({c.kind})</option>)}
            </select>
            <span className="hint">From a friend? Their invite code joins you to their circle in one step.</span>
          </label>
          <label className="field">
            <span>Invite code from a friend (optional)</span>
            <input className="input" placeholder="JOIN-ABCD" value={invite} onChange={(e) => setInvite(e.target.value.toUpperCase())} />
          </label>

          <div className="form-section"><h3>Your account</h3><p>You sign in with your mobile number.</p></div>
          <label className="field">
            <span>Full name</span>
            <input className="input" autoComplete="name" required minLength={2} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            <span>Mobile number</span>
            <input className="input" inputMode="tel" autoComplete="tel" placeholder="01712345678" required value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <label className="field">
            <span>Password</span>
            <input className="input" type="password" autoComplete="new-password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />
            <span className="hint">At least 6 characters.</span>
          </label>

          <div className="form-section">
            <h3>Health</h3>
            <p>Tick anything that is true today. Your answers are used once and never stored. Only the result (can donate, wait, or cannot) is kept.</p>
          </div>
          <div className="card soft stack">
            {questions.map((q) => (
              <label className="check" key={q.q_key}>
                <input type="checkbox" checked={yes.includes(q.q_key)}
                       onChange={(e) => setYes(e.target.checked ? [...yes, q.q_key] : yes.filter((k) => k !== q.q_key))} />
                <span>{q.question}</span>
              </label>
            ))}
          </div>

          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn red lg block" style={{ marginTop: 24 }} disabled={busy}>{busy ? "Creating your account…" : "Become a donor"}</button>
        </form>
      )}
    </div>
  );
}
