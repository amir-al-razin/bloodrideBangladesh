"use client";

import { useState } from "react";
import Map from "@/app/track/[token]/map";
import { del, post, when } from "@/lib/api";
import { enumLabel, errorText, useLang } from "@/lib/i18n";
import type { Contact, Mission } from "./types";

const COL: Record<string, string> = {
  mission_id: "মিশন আইডি",
  donor_name: "ডোনারের নাম",
  blood_group: "রক্তের গ্রুপ",
  status: "অবস্থা",
  hospital: "হাসপাতাল",
  last_move: "সর্বশেষ নড়াচড়া",
  decided: "সিদ্ধান্ত",
  median_minutes: "মধ্যক (মিনিট)",
  slowest_minutes: "সর্বোচ্চ (মিনিট)",
  chased_by_ops: "অপস তাগাদা দিয়েছে",
  requests: "আবেদন",
  filled: "পূরণ",
  still_searching: "খোঁজা চলছে",
  cancelled: "বাতিল",
  circle: "সার্কেল",
  kind: "ধরন",
  donors_alerted: "যাদের জানানো",
  donors_accepted: "যারা রাজি",
  accepted_pct: "রাজির হার (%)",
  avg_km: "গড় কিমি",
  people_in_chain: "শৃঙ্খলে মানুষ",
  deepest_level: "গভীরতম স্তর",
  donations_from_chain: "শৃঙ্খল থেকে রক্তদান",
  inviter: "আমন্ত্রণকারী",
  trips_completed: "সম্পন্ন ট্রিপ",
  trips_open: "খোলা ট্রিপ",
  fares_bdt: "ভাড়া (Tk)",
  avg_fare_bdt: "গড় ভাড়া (Tk)",
  plate_no: "নম্বর প্লেট",
  rider_type: "রাইডারের ধরন",
  rider: "রাইডার",
  rider_name: "রাইডারের নাম",
};

const ENUM_COLUMNS: Record<string, "mission" | "rider_type" | "community_kind"> = {
  status: "mission",
  rider_type: "rider_type",
  kind: "community_kind",
};

function pretty(v: unknown): string {
  if (typeof v !== "string") return String(v ?? "");
  if (/^\d{4}-\d{2}-\d{2}T/.test(v) || /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(v)) {
    const d = new Date(v.replace(" ", "T"));
    if (!isNaN(d.getTime())) return when(v);
  }
  return v;
}

export function Table({ rows }: { rows: Record<string, unknown>[] }) {
  const { lang, tx } = useLang();
  if (!rows || rows.length === 0) return <p className="small">{tx("No rows yet.", "এখনো কোনো সারি নেই।")}</p>;
  const cols = Object.keys(rows[0]);
  return (
    <div className="report-scroll">
      <table className="tabular" style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8125rem" }}>
        <thead>
          <tr>
            {cols.map((c) => (
              <th
                key={c}
                style={{
                  textAlign: "left",
                  padding: "10px 12px",
                  borderBottom: "1px solid var(--border)",
                  color: "var(--muted)",
                  fontWeight: 600,
                  whiteSpace: "nowrap",
                }}
              >
                {lang === "bn" && COL[c] ? COL[c] : c.replace(/_/g, " ")}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {cols.map((c) => (
                <td key={c} style={{ padding: "10px 12px", borderBottom: "1px solid var(--border)" }}>
                  {ENUM_COLUMNS[c] && typeof r[c] === "string"
                    ? enumLabel(ENUM_COLUMNS[c], String(r[c]), lang)
                    : pretty(r[c])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function LiveTab({
  live,
  contacts,
  topMargin,
  onReload,
  onStatus,
}: {
  live: Mission[];
  contacts: Contact[];
  topMargin?: number;
  onReload: () => void;
  onStatus: (note: string, error: string) => void;
}) {
  const { lang, tx } = useLang();
  const [mapMissionId, setMapMissionId] = useState<number | null>(null);
  const [role, setRole] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [savingContact, setSavingContact] = useState(false);

  async function addContact(e: React.FormEvent) {
    e.preventDefault();
    onStatus("", "");
    setSavingContact(true);
    try {
      await post("/api/ops/contacts", { role, name: contactName, phone: contactPhone });
      setRole("");
      setContactName("");
      setContactPhone("");
      onStatus(tx("On-call number added.", "অন-কল নম্বর যোগ হয়েছে।"), "");
      onReload();
    } catch (err) {
      onStatus("", errorText(err, lang));
    } finally {
      setSavingContact(false);
    }
  }

  async function removeContact(c: Contact) {
    if (
      !confirm(
        tx(
          `Remove ${c.name} (${c.role}) from the on-call list?`,
          `${c.name} (${c.role})-কে অন-কল তালিকা থেকে সরাবেন?`,
        ),
      )
    ) {
      return;
    }
    onStatus("", "");
    try {
      await del(`/api/ops/contacts/${c.contact_id}`);
      onStatus(tx("On-call number removed.", "অন-কল নম্বর সরানো হয়েছে।"), "");
      onReload();
    } catch (err) {
      onStatus("", errorText(err, lang));
    }
  }

  const selected = live.find((m) => m.mission_id === mapMissionId);

  return (
    <section>
      <h2 style={{ marginTop: topMargin ?? 0 }}>
        {tx("In flight", "চলমান")} {live.length > 0 && <span className="count">{live.length}</span>}
      </h2>
      {live.length === 0 && (
        <p className="card soft" style={{ marginTop: 12 }}>{tx("No mission is moving.", "কোনো মিশন চলছে না।")}</p>
      )}
      {live.length > 0 && (
        <div className="card stack" style={{ marginTop: 12 }}>
          <Table rows={live.map((m) => ({
            mission_id: m.mission_id,
            donor_name: m.donor_name,
            blood_group: m.blood_group,
            status: m.status,
            hospital: m.hospital,
            last_move: m.last_move,
            rider_name: m.rider_name ?? "",
          }))} />
          {live.some((m) => m.rider_phone) && (
            <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <span className="small">{tx("Call the rider", "রাইডারকে কল করুন")}:</span>
              {live.filter((m) => m.rider_phone).map((m) => (
                <a key={`rider-${m.mission_id}`} className="btn ghost sm tabular" href={`tel:${m.rider_phone}`}>
                  {m.rider_name ? `${m.rider_name} - ` : ""}{m.rider_phone}
                </a>
              ))}
            </div>
          )}
          <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <span className="small">{tx("Live map", "লাইভ ম্যাপ")}:</span>
            {live.map((m) => (
              <button
                key={m.mission_id}
                type="button"
                className={mapMissionId === m.mission_id ? "btn sm" : "btn ghost sm"}
                onClick={() => setMapMissionId(mapMissionId === m.mission_id ? null : m.mission_id)}
              >
                {tx("Mission", "মিশন")} {m.mission_id} ({m.blood_group})
              </button>
            ))}
          </div>
          {selected && selected.hospital_lat && selected.hospital_lng && (
            <div>
              <p className="small">
                {tx("Mission", "মিশন")} {selected.mission_id} - {selected.hospital}
                {selected.rider_lat
                  ? tx(" - rider live position shown", " - রাইডারের লাইভ অবস্থান দেখানো হচ্ছে")
                  : tx(" - waiting for rider GPS", " - রাইডারের জিপিএসের অপেক্ষায়")}
              </p>
              <Map
                riderLat={selected.rider_lat != null ? Number(selected.rider_lat) : null}
                riderLng={selected.rider_lng != null ? Number(selected.rider_lng) : null}
                hospitalLat={Number(selected.hospital_lat)}
                hospitalLng={Number(selected.hospital_lng)}
                route={null}
              />
            </div>
          )}
        </div>
      )}

      <h2 style={{ marginTop: 36 }}>{tx("On call", "অন-কল")}</h2>
      <p className="small">
        {tx("Who to ring when a blood bank is late or a rider is stuck.", "ব্লাড ব্যাংক দেরি করলে বা রাইডার আটকে গেলে কাকে ফোন করবেন।")}
      </p>
      <ul className="list card" style={{ marginTop: 12 }}>
        {contacts.map((c) => (
          <li key={c.contact_id}>
            <span>
              <b>{c.role}</b>
              <span className="small" style={{ display: "block" }}>{c.name}</span>
            </span>
            <div className="row" style={{ gap: 8 }}>
              <a className="btn ghost sm tabular" href={`tel:${c.phone}`}>{c.phone}</a>
              <button type="button" className="btn ghost sm" onClick={() => removeContact(c)}>{tx("Remove", "সরান")}</button>
            </div>
          </li>
        ))}
        {contacts.length === 0 && (
          <li><span className="small">{tx("No numbers yet. Add one below.", "এখনো কোনো নম্বর নেই। নিচে একটি যোগ করুন।")}</span></li>
        )}
      </ul>
      <form className="card stack" style={{ marginTop: 12 }} onSubmit={addContact}>
        <h3>{tx("Add on-call number", "অন-কল নম্বর যোগ করুন")}</h3>
        <div className="grid three">
          <input className="input" placeholder={tx("Role (e.g. blood bank desk)", "ভূমিকা (যেমন ব্লাড ব্যাংক ডেস্ক)")} value={role} onChange={(e) => setRole(e.target.value)} required />
          <input className="input" placeholder={tx("Name", "নাম")} value={contactName} onChange={(e) => setContactName(e.target.value)} required />
          <input className="input tabular" placeholder={tx("Phone number", "ফোন নম্বর")} value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} required />
        </div>
        <div>
          <button type="submit" className="btn sm" disabled={savingContact}>
            {savingContact ? tx("Adding...", "যোগ হচ্ছে...") : tx("Add number", "নম্বর যোগ করুন")}
          </button>
        </div>
      </form>
    </section>
  );
}
