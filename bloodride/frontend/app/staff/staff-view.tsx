"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import SignIn from "@/components/sign-in";
import Counter from "./counter";
import { get, getMe, post, when, type Me } from "@/lib/api";
import { enablePush } from "@/lib/push";

type Pending = {
  request_id: number; slip_id: number; reader_result: string; blood_group: string; bags_needed: number;
  urgency: string; needed_by: string; hospital: string; requester: string; phone: string; created_at: string;
  escalated_at: string | null; minutes_waiting: number;
};
type Decided = {
  request_id: number; blood_group: string; bags_needed: number; urgency: string; hospital: string;
  status: string; slip_status: string; approved_at: string; alerted: number; accepted: number; reviewed_by: string;
};

const URGENT_TAG: Record<string, string> = { emergency: "red", urgent: "black", scheduled: "" };

type SeenSnapshot = { at: string; ids: number[] };

function readSeen(userId: number): SeenSnapshot | null {
  try {
    const raw = window.localStorage.getItem(`bloodride_staff_last_seen_${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.ids)) return { at: String(parsed.at ?? ""), ids: parsed.ids };
  } catch {}
  return null;
}

function writeSeen(userId: number, ids: number[]): SeenSnapshot {
  const snap: SeenSnapshot = { at: new Date().toISOString(), ids };
  try {
    window.localStorage.setItem(`bloodride_staff_last_seen_${userId}`, JSON.stringify(snap));
  } catch {}
  return snap;
}

export default function StaffView() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [queue, setQueue] = useState<Pending[]>([]);
  const [recent, setRecent] = useState<Decided[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [push, setPush] = useState("");
  const [seenBaseline, setSeenBaseline] = useState<SeenSnapshot | null>(null);
  const seen = useRef<Set<number>>(new Set());
  const queueRef = useRef<Pending[]>([]);
  const initializedForUser = useRef<number | null>(null);

  const loadMe = useCallback(() => { getMe().then(setMe).catch(() => setMe(null)); }, []);

  const userId = me?.user_id ?? null;

  const load = useCallback(async () => {
    try {
      const [q, r] = await Promise.all([get<Pending[]>("/api/staff/queue"), get<Decided[]>("/api/staff/recent")]);
      // a new request while the tab is in the background: say so in the tab title
      const fresh = q.filter((p) => !seen.current.has(p.request_id));
      if (fresh.length && seen.current.size && document.hidden) document.title = `(${q.length}) New blood request`;
      q.forEach((p) => seen.current.add(p.request_id));
      queueRef.current = q;
      if (userId && initializedForUser.current !== userId) {
        initializedForUser.current = userId;
        const existing = readSeen(userId);
        setSeenBaseline(existing ?? writeSeen(userId, q.map((p) => p.request_id)));
      }
      setQueue(q);
      setRecent(r);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [userId]);

  useEffect(loadMe, [loadMe]);

  useEffect(() => {
    if (!me || (me.account_type !== "staff" && me.account_type !== "admin")) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load() only sets state after the network call
    load();
    const t = setInterval(load, 10_000);
    const onFocus = () => { document.title = "Hospital staff · BloodRide BD"; };
    const saveOnLeave = () => {
      if (initializedForUser.current === me.user_id) {
        writeSeen(me.user_id, queueRef.current.map((p) => p.request_id));
      }
    };
    const onVisibility = () => {
      if (document.hidden) saveOnLeave();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", saveOnLeave);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", saveOnLeave);
    };
  }, [me, load]);

  async function decide(p: Pending, approve: boolean) {
    if (!approve && !confirm(`Reject the ${p.blood_group} request from ${p.requester}? The family will be told it was not approved.`)) return;
    setBusy(p.request_id);
    setMessage("");
    try {
      const res = await post<{ search?: { alerted: number; radius_km: number } }>(
        `/api/staff/requests/${p.request_id}/${approve ? "approve" : "reject"}`);
      setMessage(approve
        ? `Approved. ${res.search?.alerted ?? 0} nearby ${p.blood_group} donors alerted (within ${res.search?.radius_km} km). The search widens by itself.`
        : "Rejected. No donor will be alerted.");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function markAllSeen() {
    if (!me) return;
    setSeenBaseline(writeSeen(me.user_id, queue.map((p) => p.request_id)));
  }

  async function signOut() {
    if (me && initializedForUser.current === me.user_id) {
      writeSeen(me.user_id, queueRef.current.map((p) => p.request_id));
    }
    initializedForUser.current = null;
    setSeenBaseline(null);
    await post("/api/auth/logout");
    setMe(null);
  }

  if (me === undefined) return <p className="muted">Loading…</p>;

  if (!me || (me.account_type !== "staff" && me.account_type !== "admin")) {
    return (
      <div className="card" style={{ maxWidth: 440, marginTop: 28 }}>
        <h2>Staff sign in</h2>
        {me && <p className="notice warn" style={{ marginTop: 12 }}>You are signed in as a donor. Sign in with a hospital staff account.</p>}
        <SignIn onDone={loadMe} hint="Demo: 01500000001 (Dhaka Medical College) · password bloodride123" />
      </div>
    );
  }

  const seenSet = seenBaseline ? new Set(seenBaseline.ids) : null;
  const newIds = new Set(seenSet ? queue.filter((p) => !seenSet.has(p.request_id)).map((p) => p.request_id) : []);

  return (
    <>
      <div className="spread" style={{ marginTop: 20 }}>
        <div>
          <b>{me.hospital ?? "All hospitals (admin)"}</b>
          <span className="small" style={{ display: "block" }}>{me.full_name} · refreshes every 10 seconds</span>
        </div>
        <div className="row">
          <button className="btn ghost sm" onClick={async () => setPush((await enablePush()).message)}>Notify me of new requests</button>
          {me.account_type === "admin" && <a className="btn sm" href="/admin">Admin page</a>}
          <button className="btn ghost sm" onClick={signOut}>Sign out</button>
        </div>
      </div>
      {push && <p className="small" style={{ marginTop: 8 }}>{push}</p>}

      {message && <p className="notice ok" style={{ marginTop: 20 }} role="status">{message}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      <div className="spread" style={{ marginTop: 36 }}>
        <h2>
          Waiting for approval {queue.length > 0 && <span className="count">{queue.length}</span>}
          {newIds.size > 0 && <span className="tag amber" style={{ marginLeft: 10 }}>{newIds.size} new since last look</span>}
        </h2>
        {newIds.size > 0 && (
          <button type="button" className="btn ghost sm" onClick={markAllSeen}>Mark all seen</button>
        )}
      </div>
      {queue.length === 0 && <p className="card soft" style={{ marginTop: 14 }}>Nothing waiting. New requests appear here by themselves.</p>}
      {queue.map((p) => (
        <article className="card accent req-card" key={p.request_id} style={{ marginTop: 16 }}>
          <a className="slip" href={`/api/staff/requests/${p.request_id}/slip`} target="_blank" rel="noreferrer" title="Open the slip full size">
            {/* eslint-disable-next-line @next/next/no-img-element -- private image behind the session cookie */}
            <img src={`/api/staff/requests/${p.request_id}/slip`} alt={`Doctor’s slip for request ${p.request_id}`} />
          </a>
          <div>
            <div className="row">
              <span className="group-badge sm">{p.blood_group}</span>
              <div>
                <h3>
                  {p.bags_needed} bag{p.bags_needed > 1 ? "s" : ""} · <span className={`tag ${URGENT_TAG[p.urgency]}`}>{p.urgency}</span>
                  {newIds.has(p.request_id) && <span className="tag amber" style={{ marginLeft: 8 }}>New</span>}
                </h3>
                <span className="small">Sent {when(p.created_at)} ({p.minutes_waiting} min ago) · needed by {when(p.needed_by)}</span>
                {p.escalated_at && (
                  <span className="tag red" style={{ display: "inline-flex", marginTop: 6 }}>
                    Overdue{me.account_type === "admin" ? ": call the blood bank, then approve" : ": the family is waiting"}
                  </span>
                )}
              </div>
            </div>
            <dl className="facts">
              <dt>Requested by</dt><dd>{p.requester}</dd>
              <dt>Phone</dt><dd><a href={`tel:${p.phone}`}>{p.phone}</a></dd>
              {me.account_type === "admin" && (<><dt>Hospital</dt><dd>{p.hospital}</dd></>)}
              <dt>Slip reader</dt><dd>{p.reader_result === "auto_verified" ? "Details match" : "Check by eye"}</dd>
            </dl>
            <p className="small" style={{ marginBottom: 14 }}>Check: is this slip from your hospital, recent, and for {p.blood_group}?</p>
            <div className="row">
              <button className="btn red" disabled={busy === p.request_id} onClick={() => decide(p, true)}>
                {busy === p.request_id ? "Working…" : "Approve and alert donors"}
              </button>
              <button className="btn ghost" disabled={busy === p.request_id} onClick={() => decide(p, false)}>Reject</button>
            </div>
          </div>
        </article>
      ))}

      <h2 style={{ marginTop: 44 }}>Decided in the last 48 hours</h2>
      {recent.length === 0 ? <p className="small" style={{ marginTop: 10 }}>None yet.</p> : (
        <ul className="list card" style={{ marginTop: 14 }}>
          {recent.map((r) => (
            <li key={r.request_id}>
              <span className="row nowrap">
                <span className="group-badge sm">{r.blood_group}</span>
                <span>
                  <b>{r.slip_status === "rejected" ? "Rejected" : r.status === "filled" ? "Donor found" : `Searching · ${r.alerted} alerted`}</b>
                  <span className="small" style={{ display: "block" }}>{when(r.approved_at)} by {r.reviewed_by}{me.account_type === "admin" ? ` · ${r.hospital}` : ""}</span>
                </span>
              </span>
              {r.slip_status === "rejected" ? <span className="tag">Rejected</span>
                : r.accepted > 0 ? <span className="tag green">{r.accepted} of {r.bags_needed} found</span>
                : <span className="tag amber">Searching</span>}
            </li>
          ))}
        </ul>
      )}

      <Counter />
    </>
  );
}
