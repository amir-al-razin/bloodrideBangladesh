"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import SignIn from "@/components/sign-in";
import LoadingCards from "@/components/loading";
import { get, getMe, post, when, type Me } from "@/lib/api";
import { AREAS } from "@/lib/areas";
import { enumLabel, useLang, errorText } from "@/lib/i18n";

type Counts = { waiting: number; overdue: number; searching: number; found_today: number; donors: number; ready: number };
type Req = {
  request_id: number;
  tracking_token: string;
  hospital: string;
  blood_group: string;
  bags_needed: number;
  urgency: string;
  status: string;
  slip_status: string;
  created_at: string;
  escalated_at: string | null;
  alerted: number;
  seen: number;
  accepted: number;
  rounds: number;
  requester: string;
  phone: string;
  fulfilled_from_stock_at: string | null;
};
type Hosp = { hospital_id: number; name: string; address: string; staff: { user_id: number; full_name: string; phone: string }[] };
type Blocked = { phone: string; full_name: string; requests: number; rejected: number };

function state(r: Req, lang: "en" | "bn"): [string, string] {
  const bn = lang === "bn";
  if (r.slip_status === "rejected" || r.status === "cancelled") return [bn ? "বাতিল" : "Rejected", ""];
  if (r.slip_status !== "verified") {
    return r.escalated_at
      ? [bn ? "অনুমোদনে দেরি" : "Overdue approval", "crimson"]
      : [bn ? "অনুমোদনের অপেক্ষায়" : "Waiting approval", "ochre"];
  }
  if (r.fulfilled_from_stock_at) return [bn ? "স্টক থেকে দেওয়া হয়েছে" : "Filled from stock", "emerald"];
  if (r.status === "filled") return [bn ? "ডোনার পাওয়া গেছে" : "Donor found", "emerald"];
  if (r.accepted > 0) {
    return [
      bn ? `${r.bags_needed}টির মধ্যে ${r.accepted}টি পাওয়া গেছে` : `${r.accepted} of ${r.bags_needed} found`,
      "emerald",
    ];
  }
  return [bn ? `খোঁজা হচ্ছে - রাউন্ড ${r.rounds}` : `Searching - round ${r.rounds}`, "ochre"];
}

export default function AdminView() {
  const { tx } = useLang();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [tab, setTab] = useState<"live" | "hospitals" | "blocked">("live");
  const loadMe = useCallback(() => { getMe().then(setMe).catch(() => setMe(null)); }, []);
  useEffect(loadMe, [loadMe]);

  if (me === undefined) return <LoadingCards rows={3} />;
  if (!me || me.account_type !== "admin") {
    return (
      <div className="card" style={{ maxWidth: 440, marginTop: 28 }}>
        <h2>{tx("Admin sign in", "অ্যাডমিন সাইন ইন")}</h2>
        {me && (
          <p className="notice warn" style={{ marginTop: 12 }}>
            {tx("This account is not a BloodRide admin.", "এই অ্যাকাউন্টটি BloodRide অ্যাডমিন নয়।")}
          </p>
        )}
        <SignIn
          onDone={loadMe}
          hint={tx("Demo: 01700000000 - password bloodride123", "ডেমো: 01700000000 - পাসওয়ার্ড bloodride123")}
        />
      </div>
    );
  }
  return (
    <>
      <div className="spread" style={{ marginTop: 20 }}>
        <span className="small">{me.full_name}</span>
        <div className="row">
          <Link className="btn ghost sm" href="/ops">{tx("Ops desk", "অপস ডেস্ক")}</Link>
          <Link className="btn ghost sm" href="/staff">{tx("Approve requests", "আবেদন অনুমোদন")}</Link>
          <button type="button" className="btn ghost sm" onClick={async () => { await post("/api/auth/logout"); setMe(null); }}>
            {tx("Sign out", "সাইন আউট")}
          </button>
        </div>
      </div>
      <div className="tabs" role="tablist" aria-label={tx("Admin sections", "অ্যাডমিন অংশ")}>
        <button type="button" role="tab" aria-selected={tab === "live"} className={tab === "live" ? "on" : ""} onClick={() => setTab("live")}>{tx("Live", "লাইভ")}</button>
        <button type="button" role="tab" aria-selected={tab === "hospitals"} className={tab === "hospitals" ? "on" : ""} onClick={() => setTab("hospitals")}>{tx("Hospitals & staff", "হাসপাতাল ও স্টাফ")}</button>
        <button type="button" role="tab" aria-selected={tab === "blocked"} className={tab === "blocked" ? "on" : ""} onClick={() => setTab("blocked")}>{tx("Blocked numbers", "ব্লক করা নম্বর")}</button>
      </div>
      {tab === "live" && <Live />}
      {tab === "hospitals" && <Hospitals />}
      {tab === "blocked" && <BlockedNumbers />}
    </>
  );
}

function Live() {
  const { lang, tx } = useLang();
  const [data, setData] = useState<{ counts: Counts; requests: Req[] } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const load = () => get<{ counts: Counts; requests: Req[] }>("/api/admin/overview").then(setData).catch((e) => setError(errorText(e, lang)));
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [lang]);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <LoadingCards rows={3} />;
  const c = data.counts;
  return (
    <>
      <div className="kpi-strip">
        <div className="kpi-cell">
          <span className="kpi-label">{tx("Overdue", "সময় পার")}</span>
          <span className="kpi-value" style={c.overdue ? { color: "var(--crimson)" } : undefined}>{c.overdue}</span>
        </div>
        <div className="kpi-cell">
          <span className="kpi-label">{tx("To approve", "অনুমোদন বাকি")}</span>
          <span className="kpi-value">{c.waiting}</span>
        </div>
        <div className="kpi-cell">
          <span className="kpi-label">{tx("Searching", "খোঁজা হচ্ছে")}</span>
          <span className="kpi-value">{c.searching}</span>
        </div>
        <div className="kpi-cell">
          <span className="kpi-label">{tx("Found today", "আজ পাওয়া গেছে")}</span>
          <span className="kpi-value" style={{ color: "var(--emerald)" }}>{c.found_today}</span>
        </div>
      </div>
      <p className="small tabular" style={{ marginTop: 8 }}>
        {tx(
          `${c.ready} of ${c.donors} donors can give today. Refreshes every 10 seconds.`,
          `${c.donors} জনের মধ্যে ${c.ready} জন আজ রক্ত দিতে পারবেন। প্রতি ১০ সেকেন্ডে রিফ্রেশ হয়।`,
        )}
      </p>

      <h2 style={{ marginTop: 32 }}>{tx("Last 48 hours", "গত ৪৮ ঘণ্টা")}</h2>
      {data.requests.length === 0 ? (
        <p className="card soft" style={{ marginTop: 14 }}>{tx("No requests yet.", "এখনো কোনো আবেদন নেই।")}</p>
      ) : (
        <ul className="list card" style={{ marginTop: 14 }}>
          {data.requests.map((r) => {
            const [label, tone] = state(r, lang);
            return (
              <li key={r.request_id}>
                <span className="row nowrap">
                  <span className="group-badge sm">{r.blood_group}</span>
                  <span>
                    <b>{r.hospital}</b>
                    <span className="small tabular" style={{ display: "block" }}>
                      {r.bags_needed} {tx(r.bags_needed > 1 ? "bags" : "bag", "ব্যাগ")} - {enumLabel("urgency", r.urgency, lang)} - {when(r.created_at, lang)} - {r.requester},{" "}
                      <a href={`tel:${r.phone}`}>{r.phone}</a>
                    </span>
                    {r.slip_status === "verified" && (
                      <span className="small tabular" style={{ display: "block" }}>
                        {tx(
                          `${r.alerted} alerted - ${r.seen} seen - ${r.accepted} yes`,
                          `${r.alerted} জনকে জানানো - ${r.seen} জন দেখেছেন - ${r.accepted} জন রাজি`,
                        )}
                      </span>
                    )}
                  </span>
                </span>
                <span className="row">
                  <span className={`pill-badge ${tone}`}>{label}</span>
                  {r.slip_status !== "verified" && r.status === "open"
                    ? <Link className="btn sm red" href={`/staff?request=${r.request_id}`}>{tx("Approve", "অনুমোদন")}</Link>
                    : <a className="btn sm ghost" href={`/track/${r.tracking_token}`} target="_blank" rel="noreferrer">{tx("View", "দেখুন")}</a>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function Hospitals() {
  const { lang, tx } = useLang();
  const [list, setList] = useState<Hosp[]>([]);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(() => { get<Hosp[]>("/api/admin/hospitals").then(setList).catch((e) => setError(errorText(e, lang))); }, [lang]);
  useEffect(load, [load]);

  async function run(fn: () => Promise<unknown>, done: string) {
    setError("");
    setMsg("");
    try { await fn(); setMsg(done); load(); } catch (e) { setError(errorText(e, lang)); }
  }

  return (
    <div className="stack">
      {msg && <p className="notice ok" role="status">{msg}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {list.map((h) => (
        <section className="card" key={h.hospital_id}>
          <div className="spread">
            <div><h2>{h.name}</h2><span className="small">{h.address}</span></div>
            <Link className="btn ghost sm" href={`/poster/${h.hospital_id}`}>{tx("QR poster", "QR পোস্টার")}</Link>
          </div>
          <ul className="list" style={{ marginTop: 14 }}>
            {h.staff.length === 0 && (
              <li className="small">
                {tx(
                  "No staff login yet. Requests here can only be approved by admins.",
                  "এখনো কোনো স্টাফ লগইন নেই। এখানকার আবেদন শুধু অ্যাডমিনরাই অনুমোদন করতে পারেন।",
                )}
              </li>
            )}
            {h.staff.map((s) => (
              <li key={s.user_id}>
                <span><b>{s.full_name}</b> <span className="small tabular">{s.phone}</span></span>
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() =>
                    confirm(
                      tx(
                        `Remove ${s.full_name}? They won't be able to sign in.`,
                        `${s.full_name}-কে সরাবেন? তিনি আর সাইন ইন করতে পারবেন না।`,
                      ),
                    ) &&
                    run(
                      () => post(`/api/admin/staff/${s.user_id}/remove`),
                      tx(`${s.full_name} removed.`, `${s.full_name}-কে সরানো হয়েছে।`),
                    )
                  }
                >
                  {tx("Remove", "সরান")}
                </button>
              </li>
            ))}
          </ul>
          <AddStaff
            hospitalId={h.hospital_id}
            onAdd={(body) =>
              run(
                () => post("/api/admin/staff", body),
                tx(
                  `Staff login created for ${body.full_name}. Share the phone and password with them.`,
                  `${body.full_name}-এর জন্য স্টাফ লগইন তৈরি হয়েছে। মোবাইল নম্বর ও পাসওয়ার্ড তাঁকে জানিয়ে দিন।`,
                ),
              )
            }
          />
        </section>
      ))}
      <AddHospital
        onAdd={(body) =>
          run(
            () => post("/api/admin/hospitals", body),
            tx(`${body.name} added. Create a staff login for it next.`, `${body.name} যোগ হয়েছে। এখন এর জন্য একটি স্টাফ লগইন তৈরি করুন।`),
          )
        }
      />
    </div>
  );
}

function AddStaff({ hospitalId, onAdd }: { hospitalId: number; onAdd: (b: { full_name: string; phone: string; password: string; hospital_id: number }) => void }) {
  const { tx } = useLang();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ full_name: "", phone: "", password: "" });
  if (!open) {
    return (
      <button type="button" className="linklike" style={{ marginTop: 14 }} onClick={() => setOpen(true)}>
        {tx("+ Add staff login", "+ স্টাফ লগইন যোগ করুন")}
      </button>
    );
  }
  return (
    <form
      className="row"
      style={{ marginTop: 14, alignItems: "stretch" }}
      onSubmit={(e) => {
        e.preventDefault();
        onAdd({ ...f, hospital_id: hospitalId });
        setOpen(false);
        setF({ full_name: "", phone: "", password: "" });
      }}
    >
      <input className="input" style={{ flex: "1 1 160px" }} placeholder={tx("Name or desk", "নাম বা ডেস্ক")} required minLength={2} value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />
      <input className="input tabular" style={{ flex: "1 1 140px" }} placeholder="01XXXXXXXXX" inputMode="tel" required value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
      <input className="input" style={{ flex: "1 1 140px" }} placeholder={tx("Password (8+)", "পাসওয়ার্ড (৮+)")} required minLength={8} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
      <button type="submit" className="btn">{tx("Create", "তৈরি করুন")}</button>
    </form>
  );
}

function AddHospital({ onAdd }: { onAdd: (b: { name: string; address: string; lat: number; lng: number }) => void }) {
  const { tx } = useLang();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [area, setArea] = useState("");
  return (
    <form
      className="card soft"
      onSubmit={(e) => {
        e.preventDefault();
        const a = AREAS.find((x) => x.name === area);
        if (!a) return;
        onAdd({ name, address, lat: a.lat, lng: a.lng });
        setName("");
        setAddress("");
        setArea("");
      }}
    >
      <h2>{tx("Add a hospital", "হাসপাতাল যোগ করুন")}</h2>
      <div className="row" style={{ marginTop: 12, alignItems: "stretch" }}>
        <input className="input" style={{ flex: "2 1 220px" }} placeholder={tx("Hospital name", "হাসপাতালের নাম")} required minLength={3} value={name} onChange={(e) => setName(e.target.value)} />
        <input className="input" style={{ flex: "1 1 160px" }} placeholder={tx("Address", "ঠিকানা")} value={address} onChange={(e) => setAddress(e.target.value)} />
        <select className="input" style={{ flex: "1 1 160px" }} required value={area} onChange={(e) => setArea(e.target.value)}>
          <option value="">{tx("Area", "এলাকা")}</option>
          {AREAS.map((a) => <option key={a.name}>{a.name}</option>)}
        </select>
        <button type="submit" className="btn">{tx("Add", "যোগ করুন")}</button>
      </div>
      <p className="small" style={{ marginTop: 8 }}>
        {tx("The area sets the hospital’s position for the distance search.", "এই এলাকাটিই দূরত্বের খোঁজার জন্য হাসপাতালের অবস্থান ঠিক করে।")}
      </p>
    </form>
  );
}

function BlockedNumbers() {
  const { lang, tx } = useLang();
  const [list, setList] = useState<Blocked[]>([]);
  const [phone, setPhone] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(() => { get<Blocked[]>("/api/admin/blocked").then(setList).catch((e) => setError(errorText(e, lang))); }, [lang]);
  useEffect(load, [load]);

  async function set(p: string, blocked: boolean) {
    setError("");
    setMsg("");
    try {
      await post("/api/admin/block", { phone: p, blocked });
      setMsg(
        blocked
          ? tx(`${p} is blocked from sending requests.`, `${p} নম্বরটি আবেদন পাঠাতে পারবে না, ব্লক করা হয়েছে।`)
          : tx(`${p} is unblocked.`, `${p} নম্বরের ব্লক সরানো হয়েছে।`),
      );
      setPhone("");
      load();
    } catch (e) { setError(errorText(e, lang)); }
  }

  return (
    <div className="stack">
      <form className="card" onSubmit={(e) => { e.preventDefault(); set(phone, true); }}>
        <h2>{tx("Block a number", "নম্বর ব্লক করুন")}</h2>
        <p className="small" style={{ marginTop: 4 }}>
          {tx(
            "For numbers that send fake requests. A blocked number can’t send new requests.",
            "যেসব নম্বর ভুয়া আবেদন পাঠায় তাদের জন্য। ব্লক করা নম্বর নতুন আবেদন পাঠাতে পারবে না।",
          )}
        </p>
        <div className="row" style={{ marginTop: 12 }}>
          <input className="input tabular" style={{ flex: "1 1 200px" }} placeholder="01XXXXXXXXX" inputMode="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} />
          <button type="submit" className="btn red">{tx("Block", "ব্লক করুন")}</button>
        </div>
      </form>
      {msg && <p className="notice ok" role="status">{msg}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <section className="card">
        <h2>{tx("Blocked", "ব্লক করা")}</h2>
        {list.length === 0 ? (
          <p className="small" style={{ marginTop: 8 }}>{tx("No blocked numbers.", "কোনো নম্বর ব্লক করা নেই।")}</p>
        ) : (
          <ul className="list" style={{ marginTop: 12 }}>
            {list.map((b) => (
              <li key={b.phone}>
                <span>
                  <b className="tabular">{b.phone}</b>{" "}
                  <span className="small tabular">
                    {b.full_name} - {tx(`${b.requests} requests, ${b.rejected} rejected`, `${b.requests}টি আবেদন, ${b.rejected}টি বাতিল`)}
                  </span>
                </span>
                <button type="button" className="btn ghost sm" onClick={() => set(b.phone, false)}>{tx("Unblock", "ব্লক সরান")}</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
