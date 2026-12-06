"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { get, post, when } from "@/lib/api";
import Thread from "./thread";
import Map from "./map";

type Donor = { donor: string; distance_km: string; mission_status: string; rider: string | null;
               rider_plate: string | null; codes_ready: boolean;
               rider_lat: string | null; rider_lng: string | null; rider_seen_at: string | null;
               hospital_lat: string; hospital_lng: string;
               route: { coordinates: [number, number][] } | null; route_minutes: number | null };
type BoardData = {
  request_id: number; status: string; blood_group: string; bags_needed: number; urgency: string;
  needed_by: string; created_at: string; hospital: string; slip_status: string; approved_at: string | null;
  alerted: number; seen: number; declined: number; accepted: number; backup: number;
  escalated_at: string | null; approval_minutes: number;
  rounds: number; max_rounds: number; radius_km: number; wave_minutes: number; last_wave_at: string | null;
  donors: Donor[];
  community: string | null;
  community_verified: boolean;
};

type Step = { title: string; text: string; state: "done" | "now" | "todo" };

function steps(d: BoardData): Step[] {
  const approved = d.slip_status === "verified";
  const found = d.accepted > 0;
  const enough = d.status === "filled";
  const searchText = !approved
    ? "Starts as soon as the hospital approves."
    : d.alerted === 0
      ? `No eligible donor within ${d.radius_km} km yet. Searching wider every ${d.wave_minutes} minutes.`
      : `${d.alerted} donor${d.alerted === 1 ? "" : "s"} alerted, up to ${d.radius_km} km away. ${d.seen} ha${d.seen === 1 ? "s" : "ve"} seen it.`;
  return [
    { title: "Request sent", text: `${when(d.created_at)} · ${d.hospital}`, state: "done" },
    {
      title: approved ? "Approved by the hospital" : "Waiting for the hospital to approve",
      text: approved
        ? `Approved ${when(d.approved_at)}. The slip is genuine.`
        : d.escalated_at
          ? "This is taking longer than usual, so the BloodRide team has been alerted and is contacting the blood bank. You can also ask at the blood-bank desk to approve it on BloodRide."
          : `The blood bank checks your slip, usually within ${d.approval_minutes} minutes.`,
      state: approved ? "done" : "now",
    },
    { title: "Finding donors near the hospital", text: searchText, state: !approved ? "todo" : found ? "done" : "now" },
    {
      title: enough ? "Donor found" : found ? `${d.accepted} of ${d.bags_needed} donors found` : "A donor says yes",
      text: found ? "Message them below. No phone number is ever shown." : "The message box opens as soon as a donor says yes.",
      state: enough ? "done" : found ? "now" : "todo",
    },
  ];
}

export default function Board() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<BoardData | null>(null);
  const [live, setLive] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let poll: ReturnType<typeof setInterval> | undefined;
    const es = new EventSource(`/api/track/${token}/events`);
    es.onmessage = (e) => { setData(JSON.parse(e.data)); setLive(true); };
    es.onerror = () => {
      setLive(false);
      if (!poll) poll = setInterval(() => get<BoardData>(`/api/track/${token}`).then(setData).catch(() => {}), 5000);
    };
    es.onopen = () => { if (poll) { clearInterval(poll); poll = undefined; } };
    get<BoardData>(`/api/track/${token}`).then(setData).catch((e) => setError(e.message));
    // the search widens on a timer on the server; refresh now and then so the wording stays current
    const tick = setInterval(() => get<BoardData>(`/api/track/${token}`).then(setData).catch(() => {}), 30_000);
    return () => { es.close(); clearInterval(tick); if (poll) clearInterval(poll); };
  }, [token]);

  if (error) {
    return (
      <main className="container narrow">
        <h1>Request not found</h1>
        <p className="error">{error}</p>
      </main>
    );
  }
  if (!data) return <main className="container narrow"><p className="muted">Loading your request…</p></main>;

  const cancelled = data.status === "cancelled";
  const rejected = data.slip_status === "rejected";
  const searchOver = data.slip_status === "verified" && data.accepted === 0 && data.rounds >= data.max_rounds;

  async function copyLink() {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
  }

  return (
    <main className="container narrow">
      <div className="spread">
        <p className="label" style={{ margin: 0 }}>Your request</p>
        <span className={`tag ${live ? "green live" : "amber"}`}><span className="dot" />{live ? "Live" : "Reconnecting"}</span>
      </div>

      <div className="row" style={{ marginTop: 14, alignItems: "center" }}>
        <div className="group-badge">{data.blood_group}</div>
        <div>
          <h1 style={{ fontSize: "clamp(1.8rem, 5vw, 2.6rem)" }}>{data.bags_needed} bag{data.bags_needed > 1 ? "s" : ""} needed</h1>
          <p className="muted" style={{ fontWeight: 600 }}>{data.hospital} · by {when(data.needed_by)}</p>
        </div>
      </div>

      {rejected || cancelled ? (
        <div className="notice" style={{ marginTop: 24 }}>
          <b>The hospital did not approve this request.</b> If this is a mistake, ask the blood bank desk for a new slip and send the request again.
        </div>
      ) : (
        <>
          <ol className="timeline card" style={{ marginTop: 24, padding: "24px 24px 4px" }} aria-live="polite">
            {steps(data).map((s, i) => (
              <li key={s.title} className={s.state}>
                <span className="mark">{s.state === "done" ? "✓" : i + 1}</span>
                <b>{s.title}</b>
                <span className="small">{s.text}</span>
              </li>
            ))}
          </ol>

          {data.slip_status === "verified" && (
            <div className="stats" style={{ marginTop: 20 }}>
              <div><b>{data.alerted}</b><span>Alerted</span></div>
              <div><b>{data.seen}</b><span>Seen</span></div>
              <div><b>{data.declined}</b><span>Can’t</span></div>
              <div className={data.accepted ? "hit" : ""}><b>{data.accepted}</b><span>Yes</span></div>
            </div>
          )}
          {data.backup > 0 && <p className="small" style={{ marginTop: 8 }}>{data.backup} more on the backup list, in case a donor can’t make it.</p>}

          {data.donors.length > 0 && (
            <section className="card accent" style={{ marginTop: 20 }}>
              <p className="label">Your donor{data.donors.length > 1 ? "s" : ""}</p>
              <ul className="list">
                {data.donors.map((d, i) => (
                  <li key={i}>
                    <span>
                      <b style={{ fontSize: "1.1rem" }}>{d.donor}</b>
                      <span className="small" style={{ display: "block" }}>
                        {d.distance_km} km from the hospital
                        {d.rider ? ` · rider ${d.rider} (${d.rider_plate}) is bringing them` : " · waiting for a rider"}
                      </span>
                    </span>
                    <span className="small">No number is ever shown. Use the message box below.</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {(() => {
            const withRider = data.donors.find((d) => d.rider);
            if (!withRider) return null;
            return (
              <>
                <p className="small" style={{ marginTop: 14 }}>
                  {withRider.rider_lat
                    ? `Your rider was seen at ${new Date(String(withRider.rider_seen_at)).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}.`
                    : "Your rider is on the way. The dot appears when their phone reports a position."}
                </p>
                {withRider.route_minutes ? (
                  <p className="small" style={{ marginTop: 6, fontWeight: 600 }}>
                    About {withRider.route_minutes} {withRider.route_minutes === 1 ? "minute" : "minutes"} by road. The line is
                    the route your rider will take.
                  </p>
                ) : null}
                <Map
                  riderLat={withRider.rider_lat != null ? Number(withRider.rider_lat) : null}
                  riderLng={withRider.rider_lng != null ? Number(withRider.rider_lng) : null}
                  hospitalLat={Number(withRider.hospital_lat)}
                  hospitalLng={Number(withRider.hospital_lng)}
                  route={withRider.route}
                  label="Your rider"
                />
              </>
            );
          })()}

          {searchOver && (
            <div className="notice warn" style={{ marginTop: 20 }}>
              <b>No donor has said yes yet.</b> Alerts stay open, and anyone who accepts will appear here. Meanwhile, ask the hospital’s blood bank desk, and contact volunteer groups such as Sandhani or Badhan.
            </div>
          )}

          <Thread token={token} />

          <section className="card" style={{ marginTop: 20 }}>
            <div className="spread">
              <span className="small" style={{ maxWidth: 360 }}>
                Need to speak with the donor? Our team relays the call so no phone number is ever shared.
              </span>
              <div className="row" style={{ gap: 8 }}>
                <button className="btn ghost sm" onClick={async () => {
                  try {
                    const res = await post<{ message: string }>(`/api/track/${token}/call-me`, { note: "asked from the tracking page" });
                    alert(res.message);
                  } catch (e) {
                    alert((e as Error).message);
                  }
                }}>Ask us to call</button>
                {data.donors.length > 0 && (
                  <select className="input" style={{ width: 150 }} defaultValue=""
                          onChange={async (e) => {
                            if (!e.target.value) return;
                            try {
                              await post(`/api/track/${token}/report`, { reason: e.target.value });
                              alert("Recorded. Nobody is told who reported.");
                            } catch (err) {
                              alert((err as Error).message);
                            }
                            e.target.value = "";
                          }}>
                    <option value="">Report…</option>
                    <option value="pressure">Pressure or money</option>
                    <option value="spam">No show or fake</option>
                    <option value="offensive">Offensive</option>
                    <option value="other">Something else</option>
                  </select>
                )}
              </div>
            </div>
          </section>
        </>
      )}

      <div className="card soft" style={{ marginTop: 20 }}>
        <div className="spread">
          <span className="small" style={{ maxWidth: 380 }}>Keep this private link. Anyone with it can see this request’s progress.</span>
          <button className="btn ghost sm" onClick={copyLink}>{copied ? "Link copied" : "Copy link"}</button>
        </div>
      </div>
    </main>
  );
}
