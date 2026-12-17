"use client";

// The development-only sandbox pill. It is mounted once in the root layout and renders nothing at
// all unless GET /api/dev/state answers 200 (the API answers 404 when ENVIRONMENT=production, and
// does not even mount the router), so a deployment carries no trace of it.
//
// Why it exists: a single laptop or phone driving the whole five-role lifecycle. One click switches
// the session cookie to a real persona found in whichever database is wired (3,042-donor demo or the
// 1/1/1 UMCH pilot), one click puts the rider's GPS on the geofenced point (BR046) so the map and
// the tracking page move live, and one click winds the 20-minute post-donation rest forward (BR030).

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useLang } from "@/lib/i18n";

type DevTrip = {
  trip_id: number;
  status: string;
  checklist_ok: boolean;
  pickup_code: string | null;
  arrival_code: string | null;
  dropoff_code: string | null;
  rest_remaining_seconds: number | null;
};

type DevPersona = {
  key: string;
  label: string;
  sublabel: string;
  user_id: number | null;
  target_path: string;
  active: boolean;
};

type DevSms = {
  outbox_id: number;
  phone_masked: string;
  body: string;
  request_id: number | null;
  round_no: number | null;
  created_at: string;
};

type DevPush = {
  user_id: number;
  platform: string;
  url: string;
  title: string;
  body: string;
};

type DevState = {
  user: { user_id: number; role: string; phone: string; name: string } | null;
  db_mode: string;
  donor_count: number;
  personas: DevPersona[];
  active_mission: {
    request_id: number;
    status: string;
    blood_group: string;
    component_type: string;
    hospital_name: string;
    track_path: string;
    alerted_count: number;
    trip: DevTrip | null;
  } | null;
  sms_outbox?: DevSms[];
  push_outbox?: DevPush[];
};

const ROLE_LABEL: Record<string, string> = {
  guest: "Guest",
  staff: "Staff",
  donor: "Donor",
  rider: "Rider",
  ops: "Ops",
  leader: "Leader",
  member: "Member",
};

const ROLE_LABEL_BN: Record<string, string> = {
  guest: "অতিথি",
  staff: "স্টাফ",
  donor: "রক্তদাতা",
  rider: "রাইডার",
  ops: "অপস",
  leader: "লিডার",
  member: "সদস্য",
};

function roleLabelBn(role: string): string {
  return ROLE_LABEL_BN[role] ?? role;
}

const OPEN_TRIP = ["en_route", "at_hospital", "resting", "returning"];

const TELEPORT: { target: "pickup" | "midway" | "hospital"; label: string }[] = [
  { target: "pickup", label: "GPS -> Donor Pickup" },
  { target: "midway", label: "GPS -> Midway" },
  { target: "hospital", label: "GPS -> Hospital Gate" },
];

async function readState(): Promise<DevState | null> {
  try {
    const res = await fetch("/api/dev/state", { cache: "no-store" });
    return res.status === 200 ? ((await res.json()) as DevState) : null;
  } catch {
    return null;
  }
}

export default function DevSandboxBar() {
  // A developer control, but it is on screen during a demo, so its spoken labels follow the
  // language the person switched to (audit 10C P3-5).
  const { lang, tx } = useLang();
  const [state, setState] = useState<DevState | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [tick, setTick] = useState<Record<string, number> | null>(null);

  // One fetch, one answer: 200 means the sandbox exists in this environment, anything else (404 in
  // production, API down, network blocked) means the bar behaves as if it were never shipped.
  const load = useCallback(async () => {
    setState(await readState());
  }, []);

  useEffect(() => {
    let alive = true;
    readState().then((next) => {
      if (alive) setState(next);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!state) return null;

  const role = state.user?.role ?? "guest";
  const trip = state.active_mission?.trip ?? null;
  const tripOpen = Boolean(trip && OPEN_TRIP.includes(trip.status));
  const restWindow = trip?.rest_remaining_seconds ?? null;

  function toggle() {
    setError("");
    setNote("");
    const next = !open;
    setOpen(next);
    if (next) load();           // always fresh, the database may have moved on
  }

  async function act(path: string, body: unknown, after: "redirect" | "reload" | "stay") {
    setBusy(path + JSON.stringify(body));
    setError("");
    setNote("");
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const detail = data?.detail;
        throw new Error(detail?.message ?? "That did not work");
      }
      if (after === "redirect") {
        window.location.assign(data.redirect ?? "/request");
        return;
      }
      await load();
      if (after === "reload") {
        window.location.assign(window.location.pathname + window.location.search);
        return;
      }
      setNote(
        path.includes("teleport-rider")
          ? "Rider GPS moved. The tracking page and the rider map update live."
          : "Done.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not work");
    } finally {
      setBusy("");
    }
  }

  async function runTick() {
    setBusy("tick");
    setError("");
    setNote("");
    try {
      const res = await fetch("/api/dev/escalation-tick", { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail?.message ?? "That did not work");
      setTick(data);
      await load();
      setNote(
        `Widened ${data.widened}, newly alerted ${data.newly_alerted}, expired ${data.expired}, ` +
          `stalled ${data.stalled_notified}, claims released ${data.abandoned_trips_released}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not work");
    } finally {
      setBusy("");
    }
  }

  async function testAlert() {
    setBusy("test-push");
    setError("");
    setNote("");
    try {
      const res = await fetch("/api/dev/test-webpush", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail?.message ?? "That did not work");
      await load();
      setNote(`Test alert queued for ${data.devices ?? 0} device(s) through ${data.provider}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not work");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="dev-sandbox">
      {open && (
        <section className="dev-sandbox-panel" aria-label={tx("Development sandbox", "ডেভেলপমেন্ট স্যান্ডবক্স")}>
          <div className="dev-sandbox-head">
            <div>
              <b className="dev-sandbox-title">Sandbox</b>
              <span className="dev-sandbox-meta tabular">
                {state.db_mode} db · {state.donor_count.toLocaleString()} donors
              </span>
            </div>
            <button
              type="button"
              className="dev-sandbox-close"
              aria-label={tx("Close the sandbox", "স্যান্ডবক্স বন্ধ করুন")}
              onClick={toggle}
            >
              {tx("Close", "বন্ধ")}
            </button>
          </div>

          <p className="dev-sandbox-label">Switch role</p>
          <div className="dev-sandbox-list">
            {state.personas.map((p) => (
              <button
                key={p.key}
                type="button"
                className={p.active ? "dev-sandbox-action on" : "dev-sandbox-action"}
                aria-pressed={p.active}
                disabled={busy !== ""}
                onClick={() =>
                  act("/api/dev/impersonate",
                      { user_id: p.user_id, redirect_to: p.target_path },
                      "redirect")
                }
              >
                <span className="dev-sandbox-action-label">
                  {ROLE_LABEL[p.key] ?? p.key}
                  {p.active ? " · now" : ""}
                </span>
                <span className="dev-sandbox-sub">
                  {p.label} · {p.sublabel}
                </span>
              </button>
            ))}
          </div>

          <p className="dev-sandbox-label">Rider GPS</p>
          <div className="dev-sandbox-row">
            {TELEPORT.map((t) => (
              <button
                key={t.target}
                type="button"
                className="dev-sandbox-chip"
                disabled={!tripOpen || busy !== ""}
                onClick={() =>
                  act("/api/dev/teleport-rider", { trip_id: trip?.trip_id, target: t.target }, "stay")
                }
              >
                {t.label}
              </button>
            ))}
          </div>

          <p className="dev-sandbox-label">Rest timer</p>
          <button
            type="button"
            className="dev-sandbox-chip"
            disabled={restWindow === null || busy !== ""}
            onClick={() => act("/api/dev/fast-forward-rest", {}, "reload")}
          >
            Skip 20m Rest Timer
          </button>

          <p className="dev-sandbox-label">Escalation worker</p>
          <div className="dev-sandbox-row">
            <button type="button" className="dev-sandbox-chip" disabled={busy !== ""} onClick={runTick}>
              Run Escalation Tick
            </button>
            <button type="button" className="dev-sandbox-chip" disabled={busy !== ""} onClick={testAlert}>
              Send Test Browser Alert
            </button>
          </div>
          {tick && (
            <p className="dev-sandbox-meta tabular">
              widened {tick.widened} · alerted {tick.newly_alerted} · expired {tick.expired} · stalled
              {" "}{tick.stalled_notified} · released {tick.abandoned_trips_released}
            </p>
          )}
          {state.sms_outbox && state.sms_outbox.length > 0 && (
            <div className="dev-sandbox-mission">
              <b className="dev-sandbox-mission-title">Last SMS alert</b>
              <span className="dev-sandbox-mission-line">
                {state.sms_outbox[0].phone_masked} · round {state.sms_outbox[0].round_no ?? "-"}
              </span>
              <span className="dev-sandbox-mission-line">{state.sms_outbox[0].body}</span>
              {state.push_outbox && state.push_outbox.length > 0 && (
                <span className="dev-sandbox-mission-line tabular">
                  push: {state.push_outbox[0].platform} to {state.push_outbox[0].url}
                </span>
              )}
            </div>
          )}

          {note && <p className="dev-sandbox-note" role="status">{note}</p>}
          {error && <p className="dev-sandbox-error" role="alert">{error}</p>}

          <div className="dev-sandbox-mission">
            {state.active_mission ? (
              <>
                <b className="dev-sandbox-mission-title">{state.active_mission.hospital_name}</b>
                <span className="dev-sandbox-mission-line tabular">
                  request #{state.active_mission.request_id} · {state.active_mission.status} ·{" "}
                  {state.active_mission.blood_group} ·{" "}
                  {state.active_mission.component_type?.replace(/_/g, " ")}
                </span>
                <span className="dev-sandbox-mission-line tabular">
                  {state.active_mission.alerted_count} alerted
                  {trip ? ` · trip #${trip.trip_id} · ${trip.status}` : ""}
                </span>
                {trip && (trip.pickup_code || trip.arrival_code || trip.dropoff_code) && (
                  <span className="dev-sandbox-codes tabular">
                    {trip.pickup_code && <span>pickup {trip.pickup_code}</span>}
                    {trip.arrival_code && <span>arrival {trip.arrival_code}</span>}
                    {trip.dropoff_code && <span>drop-off {trip.dropoff_code}</span>}
                  </span>
                )}
                <Link className="dev-sandbox-link" href={state.active_mission.track_path}>
                  Open the family tracking page
                </Link>
              </>
            ) : (
              <span className="dev-sandbox-mission-line">
                No request yet. Send one from Request blood, then come back here.
              </span>
            )}
          </div>
        </section>
      )}

      <button
        type="button"
        className="dev-sandbox-pill"
        aria-expanded={open}
        aria-label={tx(
          `Development sandbox, ${ROLE_LABEL[role] ?? role}`,
          `ডেভেলপমেন্ট স্যান্ডবক্স, ${roleLabelBn(role)}`,
        )}
        onClick={toggle}
      >
        Sandbox · {lang === "bn" ? roleLabelBn(role) : ROLE_LABEL[role] ?? role}
      </button>
    </div>
  );
}
