"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import SignIn from "@/components/sign-in";
import AccountSecurity from "@/components/account-security";
import LoadingCards from "@/components/loading";
import Counter from "./counter";
import {
  COMPONENTS,
  GROUPS,
  get,
  getMe,
  post,
  when,
  type FulfillStockResponse,
  type Me,
  type StaffDecided,
  type StaffPending,
  type StockEntry,
} from "@/lib/api";
import { componentLabelLang, enumLabel, requestModeLabelLang, useLang, errorText } from "@/lib/i18n";
import { enablePush } from "@/lib/push";

const URGENT_TAG: Record<string, string> = { emergency: "red", urgent: "black", scheduled: "" };

type SeenSnapshot = { at: string; ids: number[] };
type StaffTab = "queue" | "counter" | "stock" | "recent";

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
  const [tab, setTab] = useState<StaffTab>("queue");
  const [queue, setQueue] = useState<StaffPending[]>([]);
  const [recent, setRecent] = useState<StaffDecided[]>([]);
  const [stock, setStock] = useState<StockEntry[]>([]);
  const [counterCount, setCounterCount] = useState(0);
  const [busy, setBusy] = useState<number | null>(null);
  const [spawnReplacement, setSpawnReplacement] = useState<Record<number, boolean>>({});
  const [lightboxReqId, setLightboxReqId] = useState<number | null>(null);
  const [brokenSlips, setBrokenSlips] = useState<Record<number, boolean>>({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [push, setPush] = useState("");
  const [seenBaseline, setSeenBaseline] = useState<SeenSnapshot | null>(null);
  const searchParams = useSearchParams();
  const focusRequestId = Number(searchParams.get("request") || 0) || null;
  const { lang, tx } = useLang();
  const cLabel = (value: string | null | undefined) => componentLabelLang(value, lang);
  const mLabel = (value: string | null | undefined) => requestModeLabelLang(value, lang);

  // Shelf stock editor & filter state
  const [stockComponent, setStockComponent] = useState<string>("whole_blood");
  const [stockGroup, setStockGroup] = useState<string>("O+");
  const [stockUnits, setStockUnits] = useState<string>("0");
  const [stockHospitalId, setStockHospitalId] = useState<string>("");
  const [stockFilter, setStockFilter] = useState<string>("all");
  const [savingStock, setSavingStock] = useState(false);

  const seen = useRef<Set<number>>(new Set());
  const queueRef = useRef<StaffPending[]>([]);
  const initializedForUser = useRef<number | null>(null);

  const loadMe = useCallback(() => { getMe().then(setMe).catch(() => setMe(null)); }, []);
  const userId = me?.user_id ?? null;

  const load = useCallback(async () => {
    try {
      const [q, r, st, c] = await Promise.all([
        get<StaffPending[]>("/api/staff/queue"),
        get<StaffDecided[]>("/api/staff/recent"),
        get<StockEntry[]>("/api/staff/stock"),
        get<unknown[]>("/api/staff/counter").catch(() => []),
      ]);
      const fresh = q.filter((p) => !seen.current.has(p.request_id));
      if (fresh.length && seen.current.size && document.hidden) {
        document.title = tx(`(${q.length}) New blood request`, `(${q.length}) নতুন রক্তের আবেদন`);
      }
      q.forEach((p) => seen.current.add(p.request_id));
      queueRef.current = q;
      if (userId && initializedForUser.current !== userId) {
        initializedForUser.current = userId;
        const existing = readSeen(userId);
        setSeenBaseline(existing ?? writeSeen(userId, q.map((p) => p.request_id)));
      }
      setQueue(q);
      setRecent(r);
      setStock(st);
      setCounterCount(c.length);
      setError("");
    } catch (e) {
      setError(errorText(e, lang));
    }
  }, [userId, tx, lang]);

  useEffect(loadMe, [loadMe]);

  useEffect(() => {
    if (!me || (me.account_type !== "staff" && me.account_type !== "admin")) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load() only sets state after network call
    load();
    const t = setInterval(load, 10_000);
    const onFocus = () => { document.title = "Hospital staff - BloodRide BD"; };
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

  useEffect(() => {
    if (!focusRequestId || tab !== "queue") return;
    if (!queue.some((p) => p.request_id === focusRequestId)) return;
    document.getElementById(`req-${focusRequestId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focusRequestId, queue, tab]);

  async function decide(p: StaffPending, approve: boolean) {
    if (
      approve &&
      !confirm(
        tx(
          `Approve ${p.blood_group} request (${p.bags_needed} ${p.bags_needed > 1 ? "bags" : "bag"}) for ${p.requester} and alert nearby donors?`,
          `${p.requester}-এর ${p.blood_group} (${p.bags_needed} ব্যাগ) আবেদন অনুমোদন করে কাছের ডোনারদের অ্যালার্ট পাঠাবেন?`,
        ),
      )
    ) {
      return;
    }
    if (
      !approve &&
      !confirm(
        tx(
          `Reject the ${p.blood_group} request from ${p.requester}? The family will be told it was not approved.`,
          `${p.requester}-এর ${p.blood_group} আবেদন বাতিল করবেন? পরিবারকে জানানো হবে এটি অনুমোদন পায়নি।`,
        ),
      )
    ) {
      return;
    }
    setBusy(p.request_id);
    setMessage("");
    setError("");
    try {
      const res = await post<{ search?: { alerted: number; radius_km: number } }>(
        `/api/staff/requests/${p.request_id}/${approve ? "approve" : "reject"}`,
      );
      setMessage(
        approve
          ? tx(
              `Approved. ${res.search?.alerted ?? 0} nearby ${p.blood_group} donors alerted (within ${res.search?.radius_km} km). The search widens by itself.`,
              `অনুমোদিত। ${res.search?.radius_km} কিমি ভেতরে ${res.search?.alerted ?? 0} জন ${p.blood_group} ডোনারকে জানানো হয়েছে। খোঁজা নিজে নিজেই বিস্তৃত হচ্ছে।`,
            )
          : tx("Rejected. No donor will be alerted.", "বাতিল করা হয়েছে। কোনো ডোনারকে অ্যালার্ট দেওয়া হবে না।"),
      );
      await load();
    } catch (e) {
      setError(errorText(e, lang));
    } finally {
      setBusy(null);
    }
  }

  async function fulfillFromStock(p: StaffPending) {
    const withReplacement = spawnReplacement[p.request_id] ?? true;
    setBusy(p.request_id);
    setMessage("");
    setError("");
    try {
      const res = await post<FulfillStockResponse>(
        `/api/staff/requests/${p.request_id}/fulfill-stock`,
        { spawn_replacement: withReplacement },
      );
      setMessage(
        tx(
          `Fulfilled from hospital stock (${res.remaining_units} units left).` +
            (res.replacement_request_id ? ` Replacement search #${res.replacement_request_id} started.` : ""),
          `হাসপাতালের স্টক থেকে দেওয়া হয়েছে (আর ${res.remaining_units} ইউনিট আছে)।` +
            (res.replacement_request_id ? ` রিপ্লেসমেন্ট খোঁজ #${res.replacement_request_id} শুরু হয়েছে।` : ""),
        ),
      );
      await load();
    } catch (e) {
      setError(errorText(e, lang));
    } finally {
      setBusy(null);
    }
  }

  async function saveStock(e: React.FormEvent) {
    e.preventDefault();
    setSavingStock(true);
    setMessage("");
    setError("");
    try {
      await post("/api/staff/stock", {
        component: stockComponent,
        blood_group: stockGroup,
        units_available: Number(stockUnits),
        ...(me?.account_type === "admin" && stockHospitalId ? { hospital_id: Number(stockHospitalId) } : {}),
      });
      setMessage(
        tx(
          `Updated ${stockGroup} ${cLabel(stockComponent)} shelf stock to ${stockUnits} units.`,
          `${stockGroup} ${cLabel(stockComponent)} শেলফ স্টক ${stockUnits} ইউনিটে আপডেট হয়েছে।`,
        ),
      );
      await load();
    } catch (err) {
      setError(errorText(err, lang));
    } finally {
      setSavingStock(false);
    }
  }

  async function adjustStock(entry: StockEntry, delta: number) {
    const nextUnits = Math.max(0, Math.min(500, (entry.units_available || 0) + delta));
    setSavingStock(true);
    setMessage("");
    setError("");
    try {
      await post("/api/staff/stock", {
        component: entry.component,
        blood_group: entry.blood_group,
        units_available: nextUnits,
        ...(entry.hospital_id ? { hospital_id: entry.hospital_id } : {}),
      });
      setMessage(
        tx(
          `Updated ${entry.blood_group} ${cLabel(entry.component)} shelf stock to ${nextUnits} units.`,
          `${entry.blood_group} ${cLabel(entry.component)} শেলফ স্টক ${nextUnits} ইউনিটে আপডেট হয়েছে।`,
        ),
      );
      await load();
    } catch (err) {
      setError(errorText(err, lang));
    } finally {
      setSavingStock(false);
    }
  }

  function markAllSeen() {
    if (!me) return;
    setSeenBaseline(writeSeen(me.user_id, queue.map((p) => p.request_id)));
  }

  async function widenSearch(r: StaffDecided) {
    setBusy(r.request_id);
    setMessage("");
    setError("");
    try {
      await post("/api/ops/escalation-tick");
      setMessage(
        tx(
          `Checked next search ring for ${r.blood_group} request #${r.request_id}.`,
          `আবেদন #${r.request_id} (${r.blood_group})-এর পরবর্তী রিংয়ে অ্যালার্ট পরীক্ষা করা হয়েছে।`,
        ),
      );
      await load();
    } catch (e) {
      setError(errorText(e, lang));
    } finally {
      setBusy(null);
    }
  }

  async function cancelRequest(r: StaffDecided) {
    if (
      !confirm(
        tx(
          `Cancel ${r.blood_group} request #${r.request_id}? Active alerts and searches will stop.`,
          `আবেদন #${r.request_id} (${r.blood_group}) বাতিল করবেন? চলমান সব অ্যালার্ট ও খোঁজা বন্ধ হয়ে যাবে।`,
        ),
      )
    ) {
      return;
    }
    setBusy(r.request_id);
    setMessage("");
    setError("");
    try {
      await post(`/api/staff/requests/${r.request_id}/cancel`);
      setMessage(tx(`Request #${r.request_id} cancelled.`, `আবেদন #${r.request_id} বাতিল করা হয়েছে।`));
      await load();
    } catch (e) {
      setError(errorText(e, lang));
    } finally {
      setBusy(null);
    }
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

  if (me === undefined) return <LoadingCards rows={4} />;

  if (!me || (me.account_type !== "staff" && me.account_type !== "admin")) {
    return (
      <div className="card" style={{ maxWidth: 440, marginTop: 28 }}>
        <h2>{tx("Staff sign in", "স্টাফ সাইন ইন")}</h2>
        {me && (
          <p className="notice warn" style={{ marginTop: 12 }}>
            {tx(
              "You are signed in as a donor. Sign in with a hospital staff account.",
              "আপনি ডোনার হিসাবে সাইন ইন করেছেন। হাসপাতালের স্টাফ অ্যাকাউন্ট দিয়ে সাইন ইন করুন।",
            )}
          </p>
        )}
        <SignIn
          onDone={loadMe}
          hint={tx(
            "Demo: 01500000001 (Dhaka Medical College) - password bloodride123",
            "ডেমো: 01500000001 (ঢাকা মেডিকেল কলেজ) - পাসওয়ার্ড bloodride123",
          )}
        />
      </div>
    );
  }

  const seenSet = seenBaseline ? new Set(seenBaseline.ids) : null;
  const newIds = new Set(seenSet ? queue.filter((p) => !seenSet.has(p.request_id)).map((p) => p.request_id) : []);
  const overdueCount = queue.filter((p) => Boolean(p.escalated_at)).length;
  const totalStockUnits = stock.reduce((acc, s) => acc + (s.units_available || 0), 0);

  return (
    <>
      <div className="spread" style={{ marginTop: 20 }}>
        <div>
          <b>{me.hospital ?? tx("All hospitals (admin)", "সব হাসপাতাল (অ্যাডমিন)")}</b>
          <span className="small" style={{ display: "block" }}>
            {me.full_name} - {tx("refreshes every 10 seconds", "প্রতি ১০ সেকেন্ডে রিফ্রেশ হয়")}
          </span>
        </div>
        <div className="row">
          <button type="button" className="btn ghost sm" onClick={async () => setPush((await enablePush()).message)}>
            {tx("Notify me of new requests", "নতুন অনুরোধের নোটিফিকেশন দিন")}
          </button>
          {me.account_type === "admin" && <a className="btn sm" href="/admin">{tx("Admin page", "অ্যাডমিন পেজ")}</a>}
          <button type="button" className="btn ghost sm" onClick={signOut}>{tx("Sign out", "সাইন আউট")}</button>
        </div>
      </div>
      {push && <p className="small" style={{ marginTop: 8 }}>{push}</p>}

      <div className="kpi-strip" style={{ marginTop: 20 }}>
        <div className="kpi-cell">
          <span className="kpi-label">{tx("Slip queue", "স্লিপ কিউ")}</span>
          <span className="kpi-value">{queue.length}</span>
        </div>
        <div className="kpi-cell">
          <span className="kpi-label">{tx("Overdue", "সময় পার")}</span>
          <span className="kpi-value" style={overdueCount > 0 ? { color: "var(--crimson)" } : undefined}>{overdueCount}</span>
        </div>
        <div className="kpi-cell">
          <span className="kpi-label">{tx("At counter", "কাউন্টারে")}</span>
          <span className="kpi-value">{counterCount}</span>
        </div>
        <div className="kpi-cell">
          <span className="kpi-label">{tx("Shelf units", "শেলফ ইউনিট")}</span>
          <span className="kpi-value">{totalStockUnits}</span>
        </div>
      </div>

      {message && <p className="notice ok" style={{ marginTop: 16 }} role="status">{message}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      <div className="tabs" role="tablist" aria-label={tx("Staff desk sections", "স্টাফ ডেস্কের অংশ")}>
        <button type="button" role="tab" aria-selected={tab === "queue"} className={tab === "queue" ? "on" : ""} onClick={() => setTab("queue")}>
          {tx("Slip Queue", "স্লিপ যাচাই")} {queue.length > 0 && <span className="count">{queue.length}</span>}
        </button>
        <button type="button" role="tab" aria-selected={tab === "counter"} className={tab === "counter" ? "on" : ""} onClick={() => setTab("counter")}>
          {tx("At the counter", "কাউন্টারে উপস্থিত")} {counterCount > 0 && <span className="count">{counterCount}</span>}
        </button>
        <button type="button" role="tab" aria-selected={tab === "stock"} className={tab === "stock" ? "on" : ""} onClick={() => setTab("stock")}>
          {tx("Shelf Stock", "ব্লাড ব্যাংক স্টক")}
        </button>
        <button type="button" role="tab" aria-selected={tab === "recent"} className={tab === "recent" ? "on" : ""} onClick={() => setTab("recent")}>
          {tx("Recent Decisions", "সাম্প্রতিক সিদ্ধান্ত")}
        </button>
      </div>

      {tab === "queue" && (
        <section>
          <div className="spread">
            <h2>
              {tx("Waiting for approval", "অনুমোদনের অপেক্ষায়")} {queue.length > 0 && <span className="count">{queue.length}</span>}
              {newIds.size > 0 && (
                <span className="tag amber" style={{ marginLeft: 10 }}>
                  {tx(`${newIds.size} new since last look`, `শেষ দেখার পর ${newIds.size} নতুন`)}
                </span>
              )}
            </h2>
            {newIds.size > 0 && (
              <button type="button" className="btn ghost sm" onClick={markAllSeen}>{tx("Mark all seen", "সব দেখেছি")}</button>
            )}
          </div>

          {queue.length === 0 && (
            <p className="card soft" style={{ marginTop: 14 }}>
              {tx("Nothing waiting. New requests appear here by themselves.", "এখন কোনো আবেদন অপেক্ষায় নেই। নতুন অনুরোধ নিজে নিজেই এখানে আসবে।")}
            </p>
          )}

          {queue.map((p, idx) => {
            const stockAvail = p.stock_units_available ?? 0;
            const canFulfillStock = stockAvail >= p.bags_needed;
            const replaceChecked = spawnReplacement[p.request_id] ?? true;
            const isFocal = idx === 0 || Boolean(p.escalated_at);

            return (
              <article
                id={`req-${p.request_id}`}
                className={`${isFocal ? "dark-card" : "card"} req-card`}
                key={p.request_id}
                style={{
                  marginTop: 16,
                  ...(focusRequestId === p.request_id ? { outline: "2px solid var(--crimson)", outlineOffset: 2 } : {}),
                }}
              >
                <div>
                  {brokenSlips[p.request_id] ? (
                    <div className="notice warn" style={{ margin: 0 }}>
                      {tx("Slip image could not be loaded. Try opening full size.", "স্লিপের ছবি লোড করা যায়নি। পুরো আকারে খুলে দেখুন।")}
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="slip"
                      style={{ width: "100%", padding: 0, cursor: "zoom-in" }}
                      onClick={() => setLightboxReqId(p.request_id)}
                      title={tx("Zoom doctor's slip", "ডাক্তারের স্লিপ বড় করে দেখুন")}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- private image behind session cookie */}
                      <img
                        src={`/api/staff/requests/${p.request_id}/slip`}
                        alt={tx(`Doctor's slip for request ${p.request_id}`, `আবেদন ${p.request_id}-এর ডাক্তারের স্লিপ`)}
                        onError={() => setBrokenSlips((prev) => ({ ...prev, [p.request_id]: true }))}
                      />
                    </button>
                  )}
                  <a
                    className="small"
                    style={{ display: "inline-block", marginTop: 8, fontWeight: 600 }}
                    href={`/api/staff/requests/${p.request_id}/slip`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {tx("Open full size", "পুরো আকারে খুলুন")}
                  </a>
                </div>

                <div>
                  <div className="row">
                    <span className="group-badge sm">{p.blood_group}</span>
                    <div>
                      <h3>
                        <span className="tabular">{p.bags_needed}</span> {tx(p.bags_needed > 1 ? "bags" : "bag", "ব্যাগ")} - {cLabel(p.component)}
                      </h3>
                      <div className="row" style={{ gap: 6, marginTop: 4 }}>
                        <span className={`tag ${URGENT_TAG[p.urgency]}`}>{enumLabel("urgency", p.urgency, lang)}</span>
                        <span className="pill-badge">{mLabel(p.request_mode)}</span>
                        {newIds.has(p.request_id) && <span className="tag amber">{tx("New", "নতুন")}</span>}
                        {p.escalated_at && <span className="tag red">{tx("Overdue", "সময় পার")}</span>}
                      </div>
                      <span className="small tabular" style={{ display: "block", marginTop: 6 }}>
                        {tx(
                          `Sent ${when(p.created_at, lang)} (${p.minutes_waiting} min ago) - needed by ${when(p.needed_by, lang)}`,
                          `পাঠানো ${when(p.created_at, lang)} (${p.minutes_waiting} মিনিট আগে) - প্রয়োজন ${when(p.needed_by, lang)}`,
                        )}
                      </span>
                    </div>
                  </div>

                  {/* OCR triage chips */}
                  <div className="row" style={{ gap: 6, marginTop: 12 }}>
                    <span className={`pill-badge ${p.reader_result === "auto_verified" ? "emerald" : "ochre"}`}>
                      {p.reader_result === "auto_verified"
                        ? tx("OCR details match", "OCR তথ্য মিলেছে")
                        : tx("Check by eye", "নিজে দেখে যাচাই করুন")}
                    </span>
                    {p.detected_component && (
                      <span className="pill-badge">OCR: {cLabel(p.detected_component)}</span>
                    )}
                    {(p.patient_uhid || p.slip_patient_uhid) && (
                      <span className="pill-badge tabular">UHID: {p.patient_uhid || p.slip_patient_uhid}</span>
                    )}
                    {p.doctor_reg_no && (
                      <span className="pill-badge tabular">Emp/BMDC: {p.doctor_reg_no}</span>
                    )}
                    {p.doctor_verified === true && (
                      <span className="pill-badge emerald">{tx("Doctor verified", "ডাক্তার যাচাইকৃত")}</span>
                    )}
                    {p.near_duplicate_of && (
                      <span className="pill-badge crimson tabular">
                        {tx(`Near duplicate of #${p.near_duplicate_of}`, `#${p.near_duplicate_of}-এর প্রায় একই স্লিপ`)}
                      </span>
                    )}
                    {p.dedup_conflict_of && (
                      <span className="pill-badge crimson tabular">
                        {tx(`Dedup conflict with #${p.dedup_conflict_of}`, `#${p.dedup_conflict_of}-এর সঙ্গে ডুপ্লিকেট`)}
                      </span>
                    )}
                    <span className={`stock-chip ${canFulfillStock ? "available" : stockAvail > 0 ? "low" : "empty"}`}>
                      {tx("Shelf stock", "শেলফ স্টক")}: {stockAvail} {tx(stockAvail === 1 ? "unit" : "units", "ইউনিট")}
                    </span>
                  </div>

                  <dl className="facts">
                    <dt style={isFocal ? { color: "var(--dark-muted)" } : undefined}>{tx("Requested by", "আবেদনকারী")}</dt>
                    <dd>{p.requester}</dd>
                    <dt style={isFocal ? { color: "var(--dark-muted)" } : undefined}>{tx("Phone", "ফোন")}</dt>
                    <dd className="tabular"><a href={`tel:${p.phone}`}>{p.phone}</a></dd>
                    {me.account_type === "admin" && (
                      <>
                        <dt style={isFocal ? { color: "var(--dark-muted)" } : undefined}>{tx("Hospital", "হাসপাতাল")}</dt>
                        <dd>{p.hospital}</dd>
                      </>
                    )}
                    {p.doctor_name && (
                      <>
                        <dt style={isFocal ? { color: "var(--dark-muted)" } : undefined}>{tx("Doctor", "ডাক্তার")}</dt>
                        <dd>{p.doctor_name}</dd>
                      </>
                    )}
                  </dl>

                  {canFulfillStock && (
                    <div
                      className="spread"
                      style={{
                        marginBottom: 16,
                        paddingTop: 14,
                        borderTop: isFocal ? "1px solid rgba(255, 255, 255, 0.14)" : "var(--hairline)",
                      }}
                    >
                      <div className="stack" style={{ gap: 6 }}>
                        <b style={isFocal ? { color: "#6ee7b7" } : { color: "var(--emerald)" }}>
                          {tx(
                            `Hospital shelf stock can cover this request (${stockAvail} available)`,
                            `হাসপাতালের শেলফ স্টকেই এই অনুরোধ পূরণ হবে (${stockAvail} ইউনিট আছে)`,
                          )}
                        </b>
                        <label className="check" style={{ paddingTop: 0, minHeight: 44 }}>
                          <input
                            type="checkbox"
                            checked={replaceChecked}
                            onChange={(e) => setSpawnReplacement((prev) => ({ ...prev, [p.request_id]: e.target.checked }))}
                          />
                          <span className="small">{tx("Also start a 24h replacement donor search", "২৪ ঘণ্টার রিপ্লেসমেন্ট ডোনার খোঁজও শুরু করুন")}</span>
                        </label>
                      </div>
                      <button
                        type="button"
                        className="btn ghost sm"
                        disabled={busy === p.request_id}
                        onClick={() => fulfillFromStock(p)}
                      >
                        {busy === p.request_id
                          ? tx("Working...", "কাজ চলছে...")
                          : tx("Fulfill from Hospital Stock", "স্টক থেকে প্রদান করুন")}
                      </button>
                    </div>
                  )}

                  <div className="row">
                    <button
                      type="button"
                      className="btn red"
                      disabled={busy === p.request_id}
                      onClick={() => decide(p, true)}
                    >
                      {busy === p.request_id
                        ? tx("Working...", "কাজ চলছে...")
                        : tx("Approve and alert donors", "অনুমোদন ও ডোনার অ্যালার্ট")}
                    </button>
                    <button
                      type="button"
                      className="btn ghost"
                      disabled={busy === p.request_id}
                      onClick={() => decide(p, false)}
                    >
                      {tx("Reject", "বাতিল করুন")}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {tab === "counter" && <Counter onCountChange={setCounterCount} />}

      {tab === "stock" && (
        <section className="stack">
          <div className="card">
            <h2>{tx("Update Shelf Stock", "ব্লাড ব্যাংক স্টক আপডেট")}</h2>
            <p className="small" style={{ marginTop: 4 }}>
              {tx(
                "Live units on the blood bank shelf. Requests with matching stock can be fulfilled immediately.",
                "ব্লাড ব্যাংকের শেলফে এখন যে ইউনিট আছে। মিলে গেলে আবেদন সঙ্গে সঙ্গেই পূরণ করা যায়।",
              )}
            </p>
            <form className="row" style={{ marginTop: 14, alignItems: "flex-end" }} onSubmit={saveStock}>
              <label className="field" style={{ marginTop: 0, flex: "1 1 160px" }}>
                <span>{tx("Component", "উপাদান")}</span>
                <select className="input" value={stockComponent} onChange={(e) => setStockComponent(e.target.value)}>
                  {COMPONENTS.map((c) => <option key={c.value} value={c.value}>{cLabel(c.value)}</option>)}
                </select>
              </label>
              <label className="field" style={{ marginTop: 0, flex: "1 1 120px" }}>
                <span>{tx("Blood group", "রক্তের গ্রুপ")}</span>
                <select className="input" value={stockGroup} onChange={(e) => setStockGroup(e.target.value)}>
                  {GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </label>
              <label className="field" style={{ marginTop: 0, flex: "1 1 110px" }}>
                <span>{tx("Units", "ইউনিট")}</span>
                <input
                  className="input tabular"
                  type="number"
                  min={0}
                  max={500}
                  required
                  value={stockUnits}
                  onChange={(e) => setStockUnits(e.target.value)}
                />
              </label>
              {me.account_type === "admin" && (
                <label className="field" style={{ marginTop: 0, flex: "1 1 120px" }}>
                  <span>{tx("Hospital ID", "হাসপাতাল আইডি")}</span>
                  <input
                    className="input tabular"
                    type="number"
                    placeholder={tx("Optional", "ঐচ্ছিক")}
                    value={stockHospitalId}
                    onChange={(e) => setStockHospitalId(e.target.value)}
                  />
                </label>
              )}
              <button type="submit" className="btn" disabled={savingStock}>
                {savingStock ? tx("Saving...", "সংরক্ষণ হচ্ছে...") : tx("Update stock", "স্টক আপডেট করুন")}
              </button>
            </form>
          </div>

          <div className="card">
            <div className="spread">
              <h3>{tx("Current shelf inventory", "বর্তমান শেলফ ইনভেন্টরি")}</h3>
              <select
                className="input"
                aria-label={tx("Filter shelf inventory by component", "উপাদান অনুযায়ী স্টক ছাঁকুন")}
                style={{ width: "auto", minWidth: 180 }}
                value={stockFilter}
                onChange={(e) => setStockFilter(e.target.value)}
              >
                <option value="all">{tx("All components", "সব উপাদান")}</option>
                {COMPONENTS.map((c) => <option key={c.value} value={c.value}>{cLabel(c.value)}</option>)}
              </select>
            </div>
            {stock.filter((s) => stockFilter === "all" || s.component === stockFilter).length === 0 ? (
              <p className="small" style={{ marginTop: 12 }}>
                {tx("No shelf stock recorded for this filter yet.", "এই ছাঁকনিতে এখনো কোনো স্টক নথিভুক্ত হয়নি।")}
              </p>
            ) : (
              <ul className="divider-list" style={{ marginTop: 14 }}>
                {stock
                  .filter((s) => stockFilter === "all" || s.component === stockFilter)
                  .map((s) => (
                    <li key={`${s.hospital_id ?? 0}-${s.component}-${s.blood_group}`} className="spread">
                      <span>
                        <b>{s.blood_group} - {cLabel(s.component)}</b>
                        <span className="small" style={{ display: "block" }}>
                          {s.hospital ? `${s.hospital} - ` : ""}{tx("Updated", "আপডেট")} {when(s.updated_at, lang)}
                        </span>
                      </span>
                      <div className="row" style={{ gap: 10 }}>
                        <span className={`stock-chip ${s.units_available > 2 ? "available" : s.units_available > 0 ? "low" : "empty"}`}>
                          {s.units_available} {tx(s.units_available === 1 ? "unit" : "units", "ইউনিট")}
                        </span>
                        <div className="stepper">
                          <button
                            type="button"
                            className="stepper-btn"
                            aria-label={tx(`Decrease ${s.blood_group} ${cLabel(s.component)} units`, `${s.blood_group} ${cLabel(s.component)} ইউনিট কমান`)}
                            disabled={savingStock || s.units_available <= 0}
                            onClick={() => adjustStock(s, -1)}
                          >
                            -
                          </button>
                          <span className="stepper-val">{s.units_available}</span>
                          <button
                            type="button"
                            className="stepper-btn"
                            aria-label={tx(`Increase ${s.blood_group} ${cLabel(s.component)} units`, `${s.blood_group} ${cLabel(s.component)} ইউনিট বাড়ান`)}
                            disabled={savingStock || s.units_available >= 500}
                            onClick={() => adjustStock(s, 1)}
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </li>
                  ))}
              </ul>
            )}
          </div>
        </section>
      )}

      {tab === "recent" && (
        <section>
          <h2>{tx("Decided in the last 48 hours", "গত ৪৮ ঘণ্টার সিদ্ধান্ত")}</h2>
          {recent.length === 0 ? (
            <p className="small" style={{ marginTop: 10 }}>{tx("None yet.", "এখনো কিছু নেই।")}</p>
          ) : (
            <ul className="list card" style={{ marginTop: 14 }}>
              {recent.map((r) => (
                <li key={r.request_id}>
                  <span className="row nowrap">
                    <span className="group-badge sm">{r.blood_group}</span>
                    <span>
                      <b>
                        {r.fulfilled_from_stock_at
                          ? tx("Fulfilled from Shelf Stock", "শেলফ স্টক থেকে পূরণ")
                          : r.slip_status === "rejected"
                            ? tx("Rejected", "বাতিল")
                            : r.status === "filled"
                              ? tx("Donor found", "ডোনার পাওয়া গেছে")
                              : tx(`Searching - ${r.alerted} alerted`, `খোঁজা হচ্ছে - ${r.alerted} জনকে জানানো হয়েছে`)}
                      </b>
                      <span className="small" style={{ display: "block" }}>
                        {cLabel(r.component)} - {mLabel(r.request_mode)}
                        {r.rounds
                          ? ` - ${tx(
                              `Round ${r.rounds}${r.radius_km ? ` (${r.radius_km} km)` : ""}`,
                              `রাউন্ড ${r.rounds}${r.radius_km ? ` (${r.radius_km} কিমি)` : ""}`,
                            )}`
                          : ""}
                      </span>
                      <span className="small" style={{ display: "block" }}>
                        {when(r.reviewed_at || r.approved_at, lang)} {tx("by", "সম্পাদন")} {r.reviewed_by ?? tx("Staff", "স্টাফ")}
                        {r.verifier_role ? ` (${enumLabel("verifier_role", r.verifier_role, lang)})` : ""}
                        {me.account_type === "admin" ? ` - ${r.hospital}` : ""}
                      </span>
                    </span>
                  </span>
                  <div className="row" style={{ gap: 8 }}>
                    {r.fulfilled_from_stock_at ? (
                      <span className="pill-badge emerald">{tx("Shelf stock", "শেলফ স্টক")}</span>
                    ) : r.slip_status === "rejected" ? (
                      <span className="tag">{tx("Rejected", "বাতিল")}</span>
                    ) : r.status === "cancelled" ? (
                      <span className="tag">{tx("Cancelled", "বাতিল")}</span>
                    ) : r.accepted > 0 ? (
                      <span className="tag green tabular">
                        {tx(`${r.accepted} of ${r.bags_needed} found`, `${r.bags_needed}টির মধ্যে ${r.accepted}টি পাওয়া গেছে`)}
                      </span>
                    ) : (
                      <span className="tag amber">{tx("Searching", "খোঁজা হচ্ছে")}</span>
                    )}
                    {r.slip_status === "verified" && r.status === "open" && !r.fulfilled_from_stock_at && (
                      <>
                        <button
                          type="button"
                          className="btn ghost sm"
                          disabled={busy === r.request_id}
                          onClick={() => widenSearch(r)}
                        >
                          {tx("Alert next ring", "পরবর্তী রিংয়ে অ্যালার্ট")}
                        </button>
                        <button
                          type="button"
                          className="btn ghost sm"
                          disabled={busy === r.request_id}
                          onClick={() => cancelRequest(r)}
                        >
                          {tx("Cancel request", "আবেদন বাতিল")}
                        </button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {lightboxReqId !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tx("Doctor’s slip zoom", "ডাক্তারের স্লিপ বড় করে দেখা")}
          onClick={() => setLightboxReqId(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100,
            background: "rgba(9, 9, 11, 0.84)",
            display: "grid",
            placeItems: "center",
            padding: 20,
          }}
        >
          <div className="drawer-panel" style={{ maxWidth: 760, width: "100%" }} onClick={(e) => e.stopPropagation()}>
            <div className="spread" style={{ marginBottom: 12 }}>
              <b>{tx(`Request #${lightboxReqId} - Doctor’s slip`, `আবেদন #${lightboxReqId} - ডাক্তারের স্লিপ`)}</b>
              <button type="button" className="btn ghost sm" onClick={() => setLightboxReqId(null)}>{tx("Close", "বন্ধ করুন")}</button>
            </div>
            {brokenSlips[lightboxReqId] ? (
              <p className="notice warn" style={{ margin: 0 }}>
                {tx("Slip image could not be loaded. Try opening full size.", "স্লিপের ছবি লোড করা যায়নি। পুরো আকারে খুলে দেখুন।")}
              </p>
            ) : (
              /* eslint-disable-next-line @next/next/no-img-element -- private image behind session cookie */
              <img
                src={`/api/staff/requests/${lightboxReqId}/slip`}
                alt={tx(`Zoomed doctor’s slip for request ${lightboxReqId}`, `আবেদন ${lightboxReqId}-এর বড় করা ডাক্তারের স্লিপ`)}
                style={{ maxHeight: "75vh", width: "100%", objectFit: "contain", borderRadius: 8, background: "var(--stone)" }}
                onError={() => setBrokenSlips((prev) => ({ ...prev, [lightboxReqId]: true }))}
              />
            )}
          </div>
        </div>
      )}

      <div style={{ marginTop: 24 }}>
        <AccountSecurity headingLevel="h2" collapsible onUpdated={loadMe} />
      </div>
    </>
  );
}
