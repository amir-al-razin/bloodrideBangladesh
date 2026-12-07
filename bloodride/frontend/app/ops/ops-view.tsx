"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import SignIn from "@/components/sign-in";
import Map from "@/app/track/[token]/map";
import { del, get, getMe, post, when, type Me } from "@/lib/api";

// The ops desk (phase 1, slice 7). Everything that needs a human in one list, and the five reports.

type Item = { kind: string; id: number; what: string; since: string; hospital_id: number | null };
type Attention = { count: number; items: Item[] };
type Mission = { mission_id: number; donor_name: string; blood_group: string; status: string;
                  hospital: string; last_move: string;
                  hospital_lat: string | null; hospital_lng: string | null;
                  rider_lat: string | null; rider_lng: string | null };
type Reports = Record<string, Record<string, unknown>[]>;
type Contact = { contact_id: number; role: string; name: string; phone: string };
type Relay = { relay_id: number; request_id: number; note: string | null; created_at: string;
               blood_group: string; hospital: string; asked_by: string;
               asked_by_name: string; asked_by_phone: string;
               other_name: string | null; other_phone: string | null };

const KIND: Record<string, string> = {
  late_approval: "Waiting for a decision",
  no_rider: "No rider took the trip",
  stalled_trip: "Trip stopped moving",
  unwell_donor: "Donor felt unwell",
  call_waiting: "Somebody asked for a phone call",
  blocked_number: "Number blocked",
};

const REPORTS_META: [string, string, string][] = [
  [
    "approval_wait",
    "1. How long a blood bank takes to decide (median minutes)",
    "If a hospital’s median wait sits above 10 minutes, call its blood bank contact to check who is watching the desk or add a second staff login.",
  ],
  [
    "unfilled",
    "2. Requests per circle, and how many were filled",
    "Where still searching or cancelled stays high for a circle, run a community drive to recruit more active donors in that area before the next emergency.",
  ],
  [
    "circle_yield",
    "3. Of the donors we alerted in a circle, how many said yes",
    "Recruit where accepted % is strong; where many donors are alerted but few say yes, send a community reminder to refresh availability and quiet hours.",
  ],
  [
    "referrals",
    "4. The referral chain, and the donations that came from it",
    "Thank the top inviters and ask them to help seed new circles; never tell an inviter whether a specific invitee donated.",
  ],
  [
    "rider_fares",
    "5. What each rider completed and what they are owed",
    "Settle fares bdt for completed trips on payday, and call any rider with an open trip that has not closed.",
  ],
];

function pretty(v: unknown): string {
  if (typeof v !== "string") return String(v ?? "");
  if (/^\d{4}-\d{2}-\d{2}T/.test(v) || /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(v)) {
    const d = new Date(v.replace(" ", "T"));
    if (!isNaN(d.getTime())) return d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  }
  return v;
}

function Table({ rows }: { rows: Record<string, unknown>[] }) {
  if (!rows || rows.length === 0) return <p className="small">No rows yet.</p>;
  const cols = Object.keys(rows[0]);
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr>{cols.map((c) => <th key={c} style={{ textAlign: "left", padding: "6px 8px", borderBottom: "1px solid var(--line, #e5e5e5)" }}>{c.replace(/_/g, " ")}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>{cols.map((c) => <td key={c} style={{ padding: "6px 8px", borderBottom: "1px solid var(--line, #f2f2f2)" }}>{pretty(r[c])}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function OpsView() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [attention, setAttention] = useState<Attention | null>(null);
  const [live, setLive] = useState<Mission[]>([]);
  const [mapMissionId, setMapMissionId] = useState<number | null>(null);
  const [reports, setReports] = useState<Reports | null>(null);
  const [calls, setCalls] = useState<Relay[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [role, setRole] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [savingContact, setSavingContact] = useState(false);

  const loadMe = useCallback(() => { getMe().then(setMe).catch(() => setMe(null)); }, []);
  const load = useCallback(() => {
    get<Attention>("/api/ops/attention").then(setAttention).catch(() => {});
    get<Mission[]>("/api/ops/live").then(setLive).catch(() => {});
    get<Reports>("/api/ops/reports").then(setReports).catch(() => {});
    get<Relay[]>("/api/ops/calls").then(setCalls).catch(() => {});
    get<Contact[]>("/api/ops/contacts").then(setContacts).catch(() => {});
  }, []);
  useEffect(loadMe, [loadMe]);
  useEffect(() => {
    if (!me || me.account_type !== "admin") return;
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [me, load]);

  async function call(path: string, body?: object) {
    setNote(""); setError("");
    try {
      await post(path, body ?? {});
      setNote("Done.");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function addContact(e: React.FormEvent) {
    e.preventDefault();
    setNote(""); setError(""); setSavingContact(true);
    try {
      await post("/api/ops/contacts", { role, name: contactName, phone: contactPhone });
      setRole(""); setContactName(""); setContactPhone("");
      setNote("On-call number added.");
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingContact(false);
    }
  }

  async function removeContact(c: Contact) {
    if (!confirm(`Remove ${c.name} (${c.role}) from the on-call list?`)) return;
    setNote(""); setError("");
    try {
      await del(`/api/ops/contacts/${c.contact_id}`);
      setNote("On-call number removed.");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (me === undefined) return <p className="muted">Loading…</p>;
  if (!me || me.account_type !== "admin") {
    return (
      <div className="card" style={{ maxWidth: 440, marginTop: 28 }}>
        <h2>Ops sign in</h2>
        <p className="small">This is the BloodRide team&rsquo;s desk. Hospital staff have their own page at <Link href="/staff">/staff</Link>.</p>
        <SignIn onDone={loadMe} hint="Demo: 01700000000 · password bloodride123" />
      </div>
    );
  }

  return (
    <>
      <div className="spread" style={{ marginTop: 20 }}>
        <div>
          <b>Ops desk</b>
          <span className="small" style={{ display: "block" }}>{me.full_name} · refreshes every 15 seconds</span>
        </div>
        <div className="row">
          <Link className="btn ghost sm" href="/staff">Approvals</Link>
          <Link className="btn ghost sm" href="/admin">Requests</Link>
          <button className="btn ghost sm" onClick={async () => { await post("/api/auth/logout"); setMe(null); }}>Sign out</button>
        </div>
      </div>

      {note && <p className="notice ok">{note}</p>}
      {error && <p className="error">{error}</p>}

      <h2 style={{ marginTop: 30 }}>Needs a human {attention && attention.count > 0 && <span className="count">{attention.count}</span>}</h2>
      {attention?.items.length === 0 && <p className="card soft">Nothing needs chasing right now.</p>}
      {attention?.items.map((it) => (
        <article className="card stack" key={`${it.kind}-${it.id}`} style={{ marginTop: 12 }}>
          <div className="spread">
            <span>
              <b>{KIND[it.kind] ?? it.kind}</b>
              <span className="small" style={{ display: "block" }}>{it.what}</span>
            </span>
            <span className="tag amber">{when(it.since)}</span>
          </div>
          {it.kind === "no_rider" && (
            <button className="btn sm" onClick={() => call(`/api/ops/missions/${it.id}/car`)}>
              Book and pay for a car
            </button>
          )}
          {it.kind === "blocked_number" && (
            <div className="spread">
              <span className="small">Blocked automatically by two reports. The reports stay on record either way.</span>
              <button className="btn ghost sm" onClick={() => call(`/api/ops/numbers/${it.id}/unblock`)}>Unblock</button>
            </div>
          )}
          {it.kind === "unwell_donor" && <span className="small">Call the donor. Nothing here is public.</span>}
          {(it.kind === "late_approval" || it.kind === "stalled_trip") && (
            <span className="small">Chase the blood bank, or the rider, on the phone.</span>
          )}
        </article>
      ))}

      <h2 style={{ marginTop: 36 }}>Calls to make {calls.length > 0 && <span className="count">{calls.length}</span>}</h2>
      {calls.length === 0 && <p className="card soft">Nobody is waiting for a call.</p>}
      {calls.map((c) => (
        <article className="card stack" key={c.relay_id} style={{ marginTop: 12 }}>
          <div className="spread">
            <span>
              <b>{c.asked_by === "family" ? "The family" : "A donor"} on request {c.request_id}</b>
              <span className="small" style={{ display: "block" }}>
                {c.hospital} · {c.blood_group}{c.note ? ` · “${c.note}”` : ""}
              </span>
            </span>
            <span className="tag amber">{when(c.created_at)}</span>
          </div>
          <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
            <a className="btn sm" href={`tel:${c.asked_by_phone}`}>Call {c.asked_by_name} · {c.asked_by_phone}</a>
            {c.other_phone && (
              <a className="btn ghost sm" href={`tel:${c.other_phone}`}>Call {c.other_name} · {c.other_phone}</a>
            )}
            <button className="btn ghost sm" onClick={() => call(`/api/ops/calls/${c.relay_id}/done`)}>Done</button>
          </div>
        </article>
      ))}

      <h2 style={{ marginTop: 36 }}>In flight {live.length > 0 && <span className="count">{live.length}</span>}</h2>
      {live.length === 0 && <p className="card soft">No mission is moving.</p>}
      {live.length > 0 && (
        <div className="card stack" style={{ marginTop: 12 }}>
          <Table rows={live.map((m) => ({
            mission_id: m.mission_id,
            donor_name: m.donor_name,
            blood_group: m.blood_group,
            status: m.status,
            hospital: m.hospital,
            last_move: m.last_move,
          }))} />
          <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <span className="small">Live map:</span>
            {live.map((m) => (
              <button key={m.mission_id} type="button"
                      className={mapMissionId === m.mission_id ? "btn sm" : "btn ghost sm"}
                      onClick={() => setMapMissionId(mapMissionId === m.mission_id ? null : m.mission_id)}>
                Mission {m.mission_id} ({m.blood_group})
              </button>
            ))}
          </div>
          {(() => {
            const selected = live.find((m) => m.mission_id === mapMissionId);
            if (!selected || !selected.hospital_lat || !selected.hospital_lng) return null;
            return (
              <div>
                <p className="small">
                  Mission {selected.mission_id} · {selected.hospital}
                  {selected.rider_lat ? " · rider live position shown" : " · waiting for rider GPS"}
                </p>
                <Map
                  riderLat={selected.rider_lat != null ? Number(selected.rider_lat) : null}
                  riderLng={selected.rider_lng != null ? Number(selected.rider_lng) : null}
                  hospitalLat={Number(selected.hospital_lat)}
                  hospitalLng={Number(selected.hospital_lng)}
                  route={null}
                />
              </div>
            );
          })()}
        </div>
      )}

      <h2 style={{ marginTop: 36 }}>On call</h2>
      <p className="small">Who to ring when a blood bank is late or a rider is stuck. These are the numbers, not a memory.</p>
      <ul className="list card" style={{ marginTop: 12 }}>
        {contacts.map((c) => (
          <li key={c.contact_id}>
            <span>
              <b>{c.role}</b>
              <span className="small" style={{ display: "block" }}>{c.name}</span>
            </span>
            <div className="row" style={{ gap: 8 }}>
              <a className="btn ghost sm" href={`tel:${c.phone}`}>{c.phone}</a>
              <button type="button" className="btn ghost sm" onClick={() => removeContact(c)}>Remove</button>
            </div>
          </li>
        ))}
        {contacts.length === 0 && <li><span className="small">No numbers yet. Add one below.</span></li>}
      </ul>
      <form className="card stack" style={{ marginTop: 12 }} onSubmit={addContact}>
        <b>Add on-call number</b>
        <div className="grid three">
          <input className="input" placeholder="Role (e.g. DMCH blood bank)" value={role} onChange={(e) => setRole(e.target.value)} required />
          <input className="input" placeholder="Name" value={contactName} onChange={(e) => setContactName(e.target.value)} required />
          <input className="input" placeholder="Phone number" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} required />
        </div>
        <div>
          <button type="submit" className="btn sm" disabled={savingContact}>
            {savingContact ? "Adding…" : "Add number"}
          </button>
        </div>
      </form>

      <h2 style={{ marginTop: 36 }}>The five reports</h2>
      {REPORTS_META.map(([key, title, hint]) => (
        <section className="card stack" key={key} style={{ marginTop: 16 }}>
          <b>{title}</b>
          <Table rows={reports?.[key] ?? []} />
          <p className="small">{hint}</p>
        </section>
      ))}
    </>
  );
}
