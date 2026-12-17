"use client";

import { useCallback, useEffect, useState } from "react";
import PinPad from "@/components/pin-pad";
import { ApiError, get, post, when, type CounterMission } from "@/lib/api";
import { enumLabel, useLang, errorText } from "@/lib/i18n";

// The blood bank counter. The donor shows a four-digit code, staff confirm the arrival,
// the lab does its check, and then one of three verdict-only buttons. No reason is ever typed.

const WHAT: Record<string, [string, string]> = {
  reserved: ["Self-travel donor on the way", "নিজে আসছেন, পথে আছেন"],
  en_route: ["On the way, code not yet shown", "পথে আছেন, কোড এখনো দেখানো হয়নি"],
  at_hospital: ["At the counter, waiting for the lab", "কাউন্টারে, ল্যাবের অপেক্ষায়"],
  resting: ["Donated, resting", "রক্তদান সম্পন্ন, বিশ্রামে"],
  returning: ["On the way home", "বাসার পথে"],
};

function formatRestCountdown(
  donatedAt: string | null,
  restMinutesLeft: number | null,
  nowMs: number,
  tx: (en: string, bn: string) => string,
): string {
  if (donatedAt) {
    const start = new Date(donatedAt.replace(" ", "T")).getTime();
    if (!isNaN(start)) {
      const unlockAt = start + 20 * 60_000;
      const remainSec = Math.max(0, Math.ceil((unlockAt - nowMs) / 1000));
      if (remainSec === 0) return tx("00:00 - Rest finished. Return ride unlocked.", "00:00 - বিশ্রাম শেষ। ফেরার রাইড চালু।");
      const mins = Math.floor(remainSec / 60);
      const secs = remainSec % 60;
      return tx(
        `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")} left of 20-min rest before return ride unlocks.`,
        `২০ মিনিটের বিশ্রাম শেষ হতে ${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")} বাকি, তারপর ফেরার রাইড চালু হবে।`,
      );
    }
  }
  if (restMinutesLeft && restMinutesLeft > 0) {
    return tx(
      `${restMinutesLeft} min left of 20-min rest before return ride unlocks.`,
      `২০ মিনিটের বিশ্রাম শেষ হতে ${restMinutesLeft} মিনিট বাকি, তারপর ফেরার রাইড চালু হবে।`,
    );
  }
  return tx("Rest finished. The rider can take them home.", "বিশ্রাম শেষ। রাইডার তাঁকে বাসায় নিয়ে যেতে পারেন।");
}

export default function Counter({ onCountChange }: { onCountChange?: (n: number) => void }) {
  const { lang, tx } = useLang();
  const [rows, setRows] = useState<CounterMission[]>([]);
  const [codes, setCodes] = useState<Record<number, string>>({});
  const [lockedIds, setLockedIds] = useState<Record<number, boolean>>({});
  const [waitDaysByMission, setWaitDaysByMission] = useState<Record<number, string>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(() => {
    get<CounterMission[]>("/api/staff/counter")
      .then((r) => {
        setRows(r);
        onCountChange?.(r.length);
        setError("");
      })
      .catch((e) =>
        setError(tx(`Could not read the counter: ${errorText(e, lang)}`, `কাউন্টার পড়া গেল না: ${errorText(e, lang)}`)),
      );
  }, [onCountChange, tx, lang]);

  useEffect(() => {
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (!rows.some((r) => r.status === "resting")) return;
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [rows]);

  async function act(mission_id: number, path: string, body: object) {
    setError("");
    setNote("");
    setBusyId(mission_id);
    try {
      const res = await post<{ status: string }>(`/api/staff/missions/${mission_id}/${path}`, body);
      setNote(
        res.status === "at_hospital"
          ? tx("Arrival confirmed. The lab takes it from here.", "আগমন নিশ্চিত। এরপর ল্যাবের কাজ।")
          : res.status === "resting"
            ? tx(
                "Donation recorded. The donor rests for 20 minutes, then the ride home unlocks.",
                "রক্তদান নথিভুক্ত। ডোনার ২০ মিনিট বিশ্রাম নেবেন, তারপর ফেরার রাইড চালু হবে।",
              )
            : res.status === "failed_screening"
              ? tx("Recorded. This donor will not be alerted again for now.", "নথিভুক্ত। এই ডোনারকে আপাতত আর অ্যালার্ট দেওয়া হবে না।")
              : tx("Recorded.", "নথিভুক্ত হয়েছে।"),
      );
      setCodes((c) => ({ ...c, [mission_id]: "" }));
      load();
    } catch (err) {
      const msg = errorText(err, lang);
      if (err instanceof ApiError && err.code === "code_locked") {
        setLockedIds((prev) => ({ ...prev, [mission_id]: true }));
      }
      setError(msg);
      load();
    } finally {
      setBusyId(null);
    }
  }

  async function sweepStale() {
    setError("");
    setNote("");
    try {
      const res = await post<{ swept: number }>("/api/staff/counter/sweep", { stale_hours: 6 });
      setNote(
        res.swept > 0
          ? tx(
              `Cleared ${res.swept} stale ${res.swept === 1 ? "mission" : "missions"} older than 6 hours.`,
              `৬ ঘণ্টার বেশি পুরোনো ${res.swept}টি মিশন পরিষ্কার করা হয়েছে।`,
            )
          : tx("No stale missions older than 6 hours.", "৬ ঘণ্টার বেশি পুরোনো কোনো মিশন নেই।"),
      );
      load();
    } catch (err) {
      setError(errorText(err, lang));
    }
  }

  async function expireStaleRequests() {
    setError("");
    setNote("");
    try {
      const res = await post<{ expired: number }>("/api/staff/expire-stale", { grace_hours: 2 });
      setNote(
        res.expired > 0
          ? tx(
              `Expired ${res.expired} unfilled ${res.expired === 1 ? "request" : "requests"} past needed-by time.`,
              `প্রয়োজনের সময় পেরিয়ে যাওয়া ${res.expired}টি অপূরণ আবেদনের মেয়াদ শেষ করা হয়েছে।`,
            )
          : tx("No overdue unfilled requests to expire.", "মেয়াদ শেষ করার মতো কোনো অপূরণ আবেদন নেই।"),
      );
      load();
    } catch (err) {
      setError(errorText(err, lang));
    }
  }

  return (
    <section style={{ marginTop: 24 }}>
      <div className="spread">
        <h2>
          {tx("At the counter", "কাউন্টারে উপস্থিত")} {rows.length > 0 && <span className="count">{rows.length}</span>}
        </h2>
        <div className="row">
          <button type="button" className="btn ghost sm" onClick={sweepStale}>
            {tx("Sweep stale missions", "থেমে যাওয়া মিশন বাতিল করুন")}
          </button>
          <button type="button" className="btn ghost sm" onClick={expireStaleRequests}>
            {tx("Expire overdue requests", "সময় পার হওয়া আবেদনের মেয়াদ শেষ")}
          </button>
        </div>
      </div>

      {note && <p className="notice ok" style={{ marginTop: 12 }} role="status">{note}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {rows.length === 0 && (
        <p className="card soft" style={{ marginTop: 14 }}>
          {tx("Nobody is on the way or at the counter right now.", "এখন কেউ পথে নেই বা কাউন্টারে নেই।")}
        </p>
      )}

      {rows.map((m) => {
        const isLocked = Boolean(m.code_locked_at || lockedIds[m.mission_id]);
        const waitDaysVal = waitDaysByMission[m.mission_id] ?? "";
        const isFocal = m.status === "at_hospital";
        return (
          <article className={`${isFocal ? "dark-card" : "card"} stack`} key={m.mission_id} style={{ marginTop: 16 }}>
            <div className="spread">
              <span className="row nowrap">
                <span className="group-badge sm">{m.blood_group}</span>
                <span>
                  <b>{m.donor_first_name}</b>
                  <span className="small" style={{ display: "block" }}>
                    {WHAT[m.status] ? tx(WHAT[m.status][0], WHAT[m.status][1]) : m.status}
                    {m.pickup_at ? ` - ${tx("picked up", "পিকআপ")} ${when(m.pickup_at, lang)}` : ""}
                    {m.car_booked_at ? ` - ${tx("car booked", "গাড়ি বুক")}` : ""}
                    {m.hospital ? ` - ${m.hospital}` : ""}
                  </span>
                </span>
              </span>
              <span className={`pill-badge ${m.status === "at_hospital" ? "crimson" : m.status === "resting" ? "emerald" : "cobalt"}`}>
                {m.status === "at_hospital" ? tx("At the counter", "কাউন্টারে") : enumLabel("mission", m.status, lang)}
              </span>
            </div>

            {(m.status === "en_route" || (m.status === "reserved" && m.travel_mode === "self")) && (
              isLocked ? (
                <div className="spread" style={{ paddingTop: 12, borderTop: "var(--hairline)" }}>
                  <span>
                    <b style={{ color: "var(--crimson)" }}>{tx("Arrival code locked (BR039)", "আগমন কোড লক (BR039)")}</b>
                    <span className="small" style={{ display: "block" }}>
                      {tx(
                        "Too many wrong attempts. Contact BloodRide Ops to verify and unlock.",
                        "অনেকবার ভুল চেষ্টা হয়েছে। যাচাই করে খুলতে BloodRide অপস টিমকে জানান।",
                      )}
                    </span>
                  </span>
                  <span className="pill-badge crimson">{tx("Locked", "লক")}</span>
                </div>
              ) : (
                <div className="row" style={{ gap: 10, alignItems: "center" }}>
                  <PinPad
                    length={4}
                    ariaLabel={tx("4-digit arrival code", "৪ সংখ্যার কাউন্টার আগমন কোড")}
                    value={codes[m.mission_id] ?? ""}
                    onChange={(val) => setCodes({ ...codes, [m.mission_id]: val })}
                    disabled={busyId === m.mission_id}
                  />
                  <button
                    type="button"
                    className="btn"
                    disabled={busyId === m.mission_id || (codes[m.mission_id] ?? "").length !== 4}
                    onClick={() => act(m.mission_id, "arrival", { code: codes[m.mission_id] })}
                  >
                    {busyId === m.mission_id ? tx("Checking...", "যাচাই হচ্ছে...") : tx("Confirm arrival", "আগমন নিশ্চিত করুন")}
                  </button>
                </div>
              )
            )}

            {m.status === "at_hospital" && (
              <div className="stack" style={{ gap: 12, paddingTop: 14, borderTop: "1px solid rgba(255, 255, 255, 0.14)" }}>
                <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn red"
                    disabled={busyId === m.mission_id}
                    onClick={() => {
                      if (
                        !confirm(
                          tx(
                            `Confirm ${m.donor_first_name} (${m.blood_group}) donated? This records a 90-day rest and unlocks the return ride.`,
                            `${m.donor_first_name} (${m.blood_group}) রক্ত দিয়েছেন নিশ্চিত করবেন? এতে ৯০ দিনের বিশ্রাম নথিভুক্ত হবে ও ফেরার রাইড চালু হবে।`,
                          ),
                        )
                      ) {
                        return;
                      }
                      act(m.mission_id, "outcome", { outcome: "donated" });
                    }}
                  >
                    {tx("Donated", "রক্তদান সম্পন্ন")}
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={busyId === m.mission_id}
                    onClick={() =>
                      act(m.mission_id, "outcome", {
                        outcome: "not_today",
                        ...(waitDaysVal ? { wait_days: Number(waitDaysVal) } : {}),
                      })
                    }
                  >
                    {tx("Not today", "আজ নয়")}
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={busyId === m.mission_id}
                    onClick={() => act(m.mission_id, "outcome", { outcome: "cannot_accept" })}
                  >
                    {tx("Cannot accept", "গ্রহণ করা যাবে না")}
                  </button>
                </div>
                <div className="row" style={{ gap: 10 }}>
                  <label className="small" htmlFor={`wait-${m.mission_id}`} style={{ color: "var(--dark-muted)" }}>
                    {tx("Optional rest days for Not today:", "আজ নয় হলে ঐচ্ছিক বিশ্রামের দিন:")}
                  </label>
                  <select
                    id={`wait-${m.mission_id}`}
                    className="input tabular"
                    style={{ width: "auto", minHeight: 44 }}
                    value={waitDaysVal}
                    onChange={(e) => setWaitDaysByMission((prev) => ({ ...prev, [m.mission_id]: e.target.value }))}
                  >
                    <option value="">{tx("No extra wait", "অতিরিক্ত অপেক্ষা নেই")}</option>
                    <option value="7">{tx("7 days", "৭ দিন")}</option>
                    <option value="14">{tx("14 days", "১৪ দিন")}</option>
                    <option value="30">{tx("30 days", "৩০ দিন")}</option>
                    <option value="90">{tx("90 days", "৯০ দিন")}</option>
                  </select>
                </div>
              </div>
            )}

            {m.status === "resting" && (
              <div className="spread" style={{ paddingTop: 12, borderTop: "var(--hairline)" }}>
                <span className="tabular" style={{ fontWeight: 700, color: "var(--emerald)" }}>
                  {formatRestCountdown(m.donated_at, m.rest_minutes_left, nowMs, tx)}
                </span>
                {m.fare_leg1 ? (
                  <span className="pill-badge tabular">{tx("Leg 1", "১ম ধাপ")}: Tk {m.fare_leg1}</span>
                ) : null}
              </div>
            )}

            {m.status === "returning" && (
              <p className="small">
                {tx("On the way home. The donor’s drop-off code closes the trip.", "বাসার পথে। ডোনারের ড্রপ-অফ কোড দিলেই ট্রিপ শেষ হবে।")}
              </p>
            )}
          </article>
        );
      })}
    </section>
  );
}
