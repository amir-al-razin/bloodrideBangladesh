"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import SignIn from "@/components/sign-in";
import { del, get, getMe, post, type Me } from "@/lib/api";

// The circle leader's console (phase 1, slice 1).
// The view this reads has no join to health_verdict, so there is nothing here to leak.

type Counts = { members: number; available: number; not_donors: number };
type Member = { user_id: number; name: string; is_available: boolean | null; invites_joined: number };
type Invite = { code: string; kind: string; uses_left: number | null; expires_at: string | null };
type Circle = {
  circle: { community_id: number; name: string; kind: string; join_policy: string; email_domain: string | null };
  counts: Counts; members: Member[]; invites: Invite[];
};

export default function LeaderView() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [data, setData] = useState<Circle | null>(null);
  const [circles, setCircles] = useState<{ community_id: number; name: string; kind: string }[]>([]);
  const [picked, setPicked] = useState<number | null>(null);
  const [error, setError] = useState("");

  const loadMe = useCallback(() => { getMe().then(setMe).catch(() => setMe(null)); }, []);
  const load = useCallback(() => {
    get<Circle>(`/api/leader/circle${picked ? `?community_id=${picked}` : ""}`)
      .then((d) => { setData(d); setError(""); })
      .catch((e) => setError(e.message));
  }, [picked]);
  useEffect(loadMe, [loadMe]);
  useEffect(() => {
    if (me && (me.account_type === "leader" || me.account_type === "admin")) load();
    if (me?.account_type === "admin") get<{ community_id: number; name: string; kind: string }[]>("/api/leader/circles")
      .then((cs) => { setCircles(cs); setPicked((p) => p ?? cs[0]?.community_id ?? null); }).catch(() => {});
  }, [me, load]);

  async function remove(name: string, userId: number) {
    if (!confirm(`Remove ${name} from your circle? They keep their account, they just stop being part of this circle.`)) return;
    try {
      await del(`/api/leader/members/${userId}`);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (me === undefined) return <p className="muted">Loading…</p>;
  if (!me || (me.account_type !== "leader" && me.account_type !== "admin")) {
    return (
      <div className="card" style={{ maxWidth: 440, marginTop: 28 }}>
        <h2>Leader sign in</h2>
        <p className="small">Circle leaders vouch for members and remove them. If you are a donor, your page is <Link href="/donor">here</Link>.</p>
        <SignIn onDone={loadMe} hint="Demo: 01750000001 (IUT circle) · password bloodride123" />
      </div>
    );
  }
  if (error && !data) return <div className="card"><p className="error">{error}</p>{me.account_type === "admin" && <p className="small">You are an admin. Pick a circle below, or sign out and sign in as a leader: 01750000001.</p>}</div>;
  if (!data) return <p className="muted">Loading your circle…</p>;

  return (
    <>
      {me.account_type === "admin" && circles.length > 0 && (
        <label className="field" style={{ marginTop: 16 }}>
          <span>Circle (team view)</span>
          <select className="input" value={picked ?? ""} onChange={(e) => setPicked(Number(e.target.value))}>
            {circles.map((c) => <option key={c.community_id} value={c.community_id}>{c.name} ({c.kind})</option>)}
          </select>
        </label>
      )}

      <div className="spread" style={{ marginTop: 20 }}>
        <div>
          <b>{data.circle.name}</b>
          <span className="small" style={{ display: "block" }}>{data.circle.kind} · joining by {data.circle.join_policy}{data.circle.email_domain ? ` (${data.circle.email_domain})` : ""}</span>
          <span className="small" style={{ display: "block" }}>signed in as {me.full_name}</span>
        </div>
        <button className="btn ghost sm" onClick={async () => { await post("/api/auth/logout"); setMe(null); }}>Sign out</button>
      </div>

      <div className="stats" style={{ marginTop: 20 }}>
        <div className="stat"><b>{data.counts.members}</b><span className="small">members</span></div>
        <div className="stat"><b>{data.counts.available}</b><span className="small">available today</span></div>
        <div className="stat"><b>{data.counts.not_donors}</b><span className="small">leaders and helpers</span></div>
      </div>

      <h2 style={{ marginTop: 30 }}>Invite codes</h2>
      <p className="small">Give a member code to someone you vouch for. Give a family code to a family that needs donors from your circle.</p>
      <ul className="list card" style={{ marginTop: 12 }}>
        {data.invites.map((i) => (
          <li key={i.code}>
            <span><b>{i.code}</b><span className="small" style={{ display: "block" }}>{i.kind === "family" ? "aims a request at your circle" : "joins your circle"}</span></span>
            <span className="tag">{i.uses_left === null ? "unlimited" : `${i.uses_left} left`}</span>
          </li>
        ))}
      </ul>

      <h2 style={{ marginTop: 30 }}>Members</h2>
      <p className="small">Availability only. There is deliberately no health information on this page.</p>
      <ul className="list card" style={{ marginTop: 12 }}>
        {data.members.map((m) => (
          <li key={m.user_id}>
            <span>
              <b>{m.name}</b>
              <span className="small" style={{ display: "block" }}>{m.invites_joined} invited</span>
            </span>
            <span className="row">
              {m.is_available === null ? <span className="tag">helper</span>
                : m.is_available ? <span className="tag green">available</span> : <span className="tag">paused</span>}
              <button className="btn ghost sm" onClick={() => remove(m.name, m.user_id)}>Remove</button>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
