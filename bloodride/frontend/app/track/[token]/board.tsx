"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ApiError,
  formatClockTime,
  get,
  post,
  when,
  type TrackBoardData,
} from "@/lib/api";
import { copyToClipboard } from "@/lib/clipboard";
import { componentLabelLang, enumLabel, requestModeLabelLang, useLang, errorText } from "@/lib/i18n";
import LoadingCards from "@/components/loading";
import Thread from "./thread";
import Map from "./map";

type PendingCheckout = {
  mission_id: number;
  gateway_ref: string;
  amount_bdt: number;
  method: string;
  provider: string;
  suggested_trx_id?: string;
  checkout_url?: string;
};

// What the family reads for each stage of a donor's visit: [English, Bangla].
const DONOR_STAGE: Record<string, [string, string]> = {
  reserved: ["Said yes", "রাজি হয়েছেন"],
  en_route: ["On the way", "পথে আছেন"],
  at_hospital: ["At the blood bank", "ব্লাড ব্যাংকে আছেন"],
  donated: ["Gave blood", "রক্ত দিয়েছেন"],
  resting: ["Gave blood, resting", "রক্ত দিয়েছেন, বিশ্রামে"],
  returning: ["Gave blood, going home", "রক্ত দিয়েছেন, বাসায় ফিরছেন"],
  completed: ["Gave blood", "রক্ত দিয়েছেন"],
  cancelled: ["Could not donate", "রক্ত দিতে পারেননি"],
  failed_screening: ["Could not donate", "রক্ত দিতে পারেননি"],
};
const COMING = ["reserved", "en_route"];
const GAVE = ["donated", "resting", "returning", "completed"];
// The rider stays with the donor until they are home, so the map lasts as long as the trip does.
const ON_TRIP = [...COMING, "at_hospital", "resting", "returning"];

type Step = { title: string; text: string; state: "done" | "now" | "todo" };

function steps(d: TrackBoardData, lang: "en" | "bn", tx: (en: string, bn: string) => string): Step[] {
  const approved = d.slip_status === "verified";
  const fromStock = Boolean(d.fulfilled_from_stock_at);
  const found = d.accepted > 0;
  const enough = d.status === "filled" || fromStock;
  const searchText = fromStock
    ? tx("Hospital shelf stock fulfilled this request immediately.", "হাসপাতালের শেলফ স্টক থেকেই এই আবেদন সঙ্গে সঙ্গে পূরণ হয়েছে।")
    : !approved
      ? tx("Starts as soon as the hospital approves.", "হাসপাতাল অনুমোদন করলেই শুরু হবে।")
      : d.alerted === 0
        ? tx(
            `No eligible donor within ${d.radius_km} km yet. Searching wider every ${d.wave_minutes} minutes.`,
            `${d.radius_km} কিমি ভেতরে এখনো উপযুক্ত ডোনার পাওয়া যায়নি। প্রতি ${d.wave_minutes} মিনিটে আরও দূরে খোঁজা হচ্ছে।`,
          )
        : tx(
            `${d.alerted} donor${d.alerted === 1 ? "" : "s"} alerted, up to ${d.radius_km} km away. ${d.seen} ha${d.seen === 1 ? "s" : "ve"} seen it.`,
            `${d.radius_km} কিমি পর্যন্ত ${d.alerted} জন ডোনারকে জানানো হয়েছে। ${d.seen} জন দেখেছেন।`,
          );
  return [
    {
      title: tx("Request sent", "আবেদন পাঠানো হয়েছে"),
      text: `${when(d.created_at, lang)} - ${d.hospital}`,
      state: "done",
    },
    {
      title: approved
        ? tx("Approved by the hospital", "হাসপাতাল অনুমোদন করেছে")
        : tx("Waiting for the hospital to approve", "হাসপাতালের অনুমোদনের অপেক্ষায়"),
      text: approved
        ? tx(`Approved ${when(d.approved_at, lang)}. The slip is verified.`, `${when(d.approved_at, lang)} অনুমোদিত। স্লিপ যাচাই করা হয়েছে।`)
        : d.escalated_at
          ? tx(
              "Taking longer than usual. The BloodRide Ops team has been alerted and is contacting the blood bank.",
              "স্বাভাবিকের চেয়ে বেশি সময় লাগছে। BloodRide অপস টিমকে জানানো হয়েছে, তারা ব্লাড ব্যাংকের সঙ্গে কথা বলছেন।",
            )
          : tx(
              `The blood bank checks your slip, usually within ${d.approval_minutes} minutes.`,
              `ব্লাড ব্যাংক সাধারণত ${d.approval_minutes} মিনিটের মধ্যে স্লিপ দেখে নেন।`,
            ),
      state: approved || fromStock ? "done" : "now",
    },
    {
      title: fromStock
        ? tx("Issued from Hospital Stock", "হাসপাতালের স্টক থেকে দেওয়া হয়েছে")
        : tx("Finding donors near the hospital", "হাসপাতালের কাছে রক্তদাতা খোঁজা হচ্ছে"),
      text: searchText,
      state: fromStock ? "done" : !approved ? "todo" : found ? "done" : "now",
    },
    {
      title: enough
        ? fromStock
          ? tx("Shelf units ready", "শেলফের ইউনিট প্রস্তুত")
          : tx("Donor found", "রক্তদাতা পাওয়া গেছে")
        : found
          ? tx(`${d.accepted} of ${d.bags_needed} donors found`, `${d.bags_needed} জনের মধ্যে ${d.accepted} জন পাওয়া গেছে`)
          : tx("A donor says yes", "একজন রক্তদাতা রাজি হয়েছেন"),
      text: fromStock
        ? tx("Collect from the hospital blood bank counter.", "হাসপাতালের ব্লাড ব্যাংক কাউন্টার থেকে নিন।")
        : found
          ? tx("Message them below. No phone number is ever shown.", "নিচে বার্তা পাঠান। ফোন নম্বর কখনো দেখানো হয় না।")
          : tx("The message box opens as soon as a donor says yes.", "কোনো রক্তদাতা রাজি হলেই বার্তার ঘর খুলে যাবে।"),
      state: enough ? "done" : found ? "now" : "todo",
    },
  ];
}

export default function Board() {
  const { token } = useParams<{ token: string }>();
  const { lang, tx } = useLang();
  const [data, setData] = useState<TrackBoardData | null>(null);
  const [live, setLive] = useState(false);
  const [error, setError] = useState("");
  const [badLink, setBadLink] = useState(false);
  const [copied, setCopied] = useState(false);
  const [checkout, setCheckout] = useState<PendingCheckout | null>(null);
  const [payBusy, setPayBusy] = useState(false);
  const [payMsg, setPayMsg] = useState<{ text: string; warn?: boolean } | null>(null);
  const [fareHelpBusy, setFareHelpBusy] = useState(false);

  async function requestFareHelp() {
    setFareHelpBusy(true);
    setPayMsg(null);
    try {
      await post(`/api/track/${token}/request-fare-help`, {});
      setPayMsg({
        text: tx(
          "Campus Charity Fund help requested. BloodRide Ops will review it shortly.",
          "ক্যাম্পাস চ্যারিটি ফান্ডের সহায়তা চাওয়া হয়েছে। BloodRide অপস টিম শিগগিরই দেখবেন।",
        ),
      });
      setData(await get<TrackBoardData>(`/api/track/${token}`));
    } catch (e) {
      setPayMsg({ text: errorText(e, lang), warn: true });
    } finally {
      setFareHelpBusy(false);
    }
  }

  async function startPay(mission_id: number, method: "bkash" | "nagad" | "card") {
    setPayBusy(true);
    setPayMsg(null);
    try {
      const res = await post<PendingCheckout & { status?: string; fund?: string }>(
        `/api/track/${token}/pay`,
        { mission_id, method },
      );
      if (res.status === "paid") {
        setPayMsg({
          text: tx(
            `Covered by ${res.fund ?? "campus charity fund"} (Tk ${res.amount_bdt}).`,
            `${res.fund ?? "ক্যাম্পাস চ্যারিটি ফান্ড"} থেকে দেওয়া হয়েছে (Tk ${res.amount_bdt})।`,
          ),
        });
        setCheckout(null);
        setData(await get<TrackBoardData>(`/api/track/${token}`));
      } else if (res.checkout_url && !res.suggested_trx_id) {
        window.location.assign(res.checkout_url);
      } else {
        setCheckout({ ...res, mission_id });
      }
    } catch (e) {
      setPayMsg({ text: errorText(e, lang), warn: true });
    } finally {
      setPayBusy(false);
    }
  }

  async function confirmSandbox(status: "paid" | "failed") {
    if (!checkout) return;
    setPayBusy(true);
    setPayMsg(null);
    try {
      await post("/api/payments/webhook", {
        gateway_ref: checkout.gateway_ref,
        trx_id: checkout.suggested_trx_id ?? `SBX${Date.now()}`,
        status,
      });
      setPayMsg(
        status === "paid"
          ? { text: tx(`Payment confirmed (Tk ${checkout.amount_bdt}).`, `পেমেন্ট নিশ্চিত হয়েছে (Tk ${checkout.amount_bdt})।`) }
          : { text: tx("Payment marked failed. You can try again.", "পেমেন্ট ব্যর্থ হিসাবে চিহ্নিত। আবার চেষ্টা করতে পারেন।"), warn: true },
      );
      setCheckout(null);
      setData(await get<TrackBoardData>(`/api/track/${token}`));
    } catch (e) {
      setPayMsg({ text: errorText(e, lang), warn: true });
    } finally {
      setPayBusy(false);
    }
  }

  useEffect(() => {
    let poll: ReturnType<typeof setInterval> | undefined;
    const es = new EventSource(`/api/track/${token}/events`);
    es.onmessage = (e) => { setData(JSON.parse(e.data)); setLive(true); };
    es.onerror = () => {
      setLive(false);
      if (!poll) poll = setInterval(() => get<TrackBoardData>(`/api/track/${token}`).then(setData).catch(() => {}), 5000);
    };
    es.onopen = () => { if (poll) { clearInterval(poll); poll = undefined; } };
    get<TrackBoardData>(`/api/track/${token}`).then(setData).catch((e) => {
      setBadLink(e instanceof ApiError && e.status === 404);
      setError(errorText(e, lang));
    });
    const tick = setInterval(() => get<TrackBoardData>(`/api/track/${token}`).then(setData).catch(() => {}), 30_000);
    return () => { es.close(); clearInterval(tick); if (poll) clearInterval(poll); };
  }, [token, lang]);

  if (error && !data && !badLink) {
    return (
      <main className="container narrow stack">
        <h1>{tx("Can’t load your request", "আপনার আবেদন লোড করা যাচ্ছে না")}</h1>
        <p className="error">{error}</p>
        <p>{tx("Your request is not lost. Keep this link.", "আপনার আবেদন হারায়নি। এই লিংকটি রেখে দিন।")}</p>
        <div className="row">
          <button type="button" className="btn red" onClick={() => window.location.reload()}>{tx("Try again", "আবার চেষ্টা করুন")}</button>
        </div>
      </main>
    );
  }
  if (badLink) {
    return (
      <main className="container narrow">
        <h1>{tx("Request not found", "আবেদনটি পাওয়া যায়নি")}</h1>
        <p className="error">{error}</p>
        <p>
          {tx(
            "Open the full link from your request. If you cannot find it, send the request again.",
            "আবেদনের সময় পাওয়া পুরো লিংকটি খুলুন। খুঁজে না পেলে আবার আবেদন করুন।",
          )}
        </p>
        <Link className="btn red" href="/request">{tx("Request blood", "রক্তের আবেদন করুন")}</Link>
      </main>
    );
  }
  if (!data) {
    return (
      <main className="container narrow">
        <LoadingCards rows={3} label={{ en: "Loading your request", bn: "আপনার আবেদন লোড হচ্ছে" }} />
      </main>
    );
  }

  const cancelled = data.status === "cancelled";
  const expired = data.status === "expired";
  const rejected = data.slip_status === "rejected";
  const searchOver = data.slip_status === "verified" && data.accepted === 0 && data.rounds >= data.max_rounds && !data.fulfilled_from_stock_at;

  const given = data.donors.filter((d) => GAVE.includes(d.mission_status)).length;
  const allGiven = given > 0 && given >= data.bags_needed;

  async function copyLink() {
    const ok = await copyToClipboard(window.location.href);
    if (ok) {
      setCopied(true);
    } else {
      setPayMsg({ text: tx("Copy failed. Copy the address bar link.", "কপি করা যায়নি। অ্যাড্রেস বার থেকে লিংক কপি করুন।"), warn: true });
    }
  }

  return (
    <main className="container narrow">
      <section className="dark-card">
        <div className="spread" style={{ alignItems: "flex-start" }}>
          <div className="row" style={{ alignItems: "center", gap: 16 }}>
            <div className="group-badge">{data.blood_group}</div>
            <div>
              <h1 style={{ fontSize: "clamp(1.6rem, 4.2vw, 2.2rem)" }}>
                {lang === "bn" ? (
                  <>
                    <span className="tabular">{data.bags_needed}</span> ব্যাগ রক্ত প্রয়োজন
                  </>
                ) : (
                  <>
                    <span className="tabular">{data.bags_needed}</span> bag{data.bags_needed > 1 ? "s" : ""} needed
                  </>
                )}
              </h1>
              <p className="muted" style={{ fontWeight: 500, marginTop: 4 }}>
                {data.hospital} - {tx("by", "সময়")} {when(data.needed_by, lang)}
              </p>
            </div>
          </div>
          {!(rejected || cancelled || expired || data.fulfilled_from_stock_at) && (
          <span className={`pill-badge ${live ? "emerald" : "ochre"}`} style={{ flexShrink: 0 }}>
            <span className="dot" />{live ? tx("Live", "লাইভ") : tx("Reconnecting", "আবার যুক্ত হচ্ছে")}
          </span>
          )}
        </div>

        <div className="row" style={{ gap: 8, marginTop: 16 }}>
          <span className="pill-badge">{componentLabelLang(data.component, lang)}</span>
          <span className="pill-badge">{requestModeLabelLang(data.request_mode, lang)}</span>
          {data.community && (
            <span className={`pill-badge ${data.community_verified ? "emerald" : ""}`}>
              {data.community}{data.community_verified ? " (Round 0)" : ""}
            </span>
          )}
        </div>
      </section>

      {data.fulfilled_from_stock_at && (
        <div className="banner emerald" style={{ marginTop: 16 }}>
          <span>
            <b>{tx("Fulfilled from Hospital Stock", "হাসপাতালের স্টক থেকে পূরণ হয়েছে")}</b>
            <span className="small" style={{ display: "block" }}>
              {tx(
                `Issued at ${when(data.fulfilled_from_stock_at, lang)}. Please coordinate pickup at the blood bank desk.`,
                `${when(data.fulfilled_from_stock_at, lang)} ইস্যু করা হয়েছে। ব্লাড ব্যাংক ডেস্ক থেকে সংগ্রহ করুন।`,
              )}
            </span>
          </span>
          <span className="pill-badge emerald">{tx("Shelf stock", "শেলফ স্টক")}</span>
        </div>
      )}

      {rejected || cancelled || expired ? (
        <div className="notice" style={{ marginTop: 20 }}>
          <b>
            {rejected
              ? tx("The hospital did not approve this request.", "হাসপাতাল এই আবেদনটি অনুমোদন করেনি।")
              : expired
                ? tx("This blood request has expired.", "এই রক্তের আবেদনের মেয়াদ শেষ হয়ে গেছে।")
                : tx("This request was cancelled.", "এই আবেদনটি বাতিল করা হয়েছে।")}
          </b>{" "}
          {tx(
            "If blood is still needed, ask the blood bank desk for a new slip and send the request again.",
            "এখনো রক্ত লাগলে ব্লাড ব্যাংক ডেস্ক থেকে নতুন স্লিপ নিয়ে আবার আবেদন পাঠান।",
          )}
          <div style={{ marginTop: 12 }}>
            <Link className="btn red" href="/request">{tx("Request blood again", "আবার রক্তের আবেদন করুন")}</Link>
          </div>
        </div>
      ) : (
        <>
          {allGiven && (
            <div className="banner emerald" style={{ marginTop: 20 }} role="status">
              <span>
                <b>{tx("The blood has been given.", "রক্ত দেওয়া হয়ে গেছে।")}</b>
                <span className="small" style={{ display: "block" }}>
                  {tx("The blood bank takes it from here. Ask at their desk.", "এরপরের কাজ ব্লাড ব্যাংকের। তাদের ডেস্কে খোঁজ নিন।")}
                </span>
              </span>
            </div>
          )}

          <ol className="timeline card" style={{ marginTop: 20, padding: "24px 24px 4px" }} aria-live="polite">
            {steps(data, lang, tx).map((s, i) => (
              <li key={s.title} className={s.state}>
                <span className="mark tabular">{s.state === "done" ? "✓" : i + 1}</span>
                <b>{s.title}</b>
                <span className="small">{s.text}</span>
              </li>
            ))}
          </ol>

          {data.slip_status === "verified" && !data.fulfilled_from_stock_at && (
            <div className="stats" style={{ marginTop: 20 }}>
              <div><b>{data.alerted}</b><span>{tx("Alerted", "অ্যালার্ট")}</span></div>
              <div><b>{data.seen}</b><span>{tx("Seen", "দেখেছেন")}</span></div>
              <div><b>{data.declined}</b><span>{tx("Can’t", "পারছেন না")}</span></div>
              <div className={data.accepted ? "hit" : ""}><b>{data.accepted}</b><span>{tx("Yes", "রাজি")}</span></div>
            </div>
          )}
          {data.backup > 0 && (
            <p className="small tabular" style={{ marginTop: 8 }}>
              {tx(
                `${data.backup} more on the backup list, in case a donor can’t make it.`,
                `কোনো রক্তদাতা না আসতে পারলে ব্যাকআপ তালিকায় আরও ${data.backup} জন রয়েছেন।`,
              )}
            </p>
          )}

          {data.donors.length > 0 && (
            <section className="dark-card" style={{ marginTop: 20 }}>
              <h2 style={{ marginBottom: 14 }}>
                {data.donors.length > 1 ? tx("Your donors", "আপনার রক্তদাতারা") : tx("Your donor", "আপনার রক্তদাতা")}
              </h2>
              <ul className="divider-list">
                {data.donors.map((d) => (
                  <li key={d.mission_id} className="spread">
                    <span>
                      <b style={{ fontSize: "1.1rem" }}>{d.donor}</b>
                      <span className="small tabular" style={{ display: "block" }}>
                        {tx(`${d.distance_km} km from the hospital`, `হাসপাতাল থেকে ${d.distance_km} কিমি`)}
                        {!COMING.includes(d.mission_status)
                          ? ""
                          : d.rider
                          ? tx(` - rider ${d.rider} (${d.rider_plate}) is bringing them`, ` - রাইডার ${d.rider} (${d.rider_plate}) নিয়ে আসছেন`)
                          : d.car_booked_at
                            ? tx(" - car booked by BloodRide Ops", " - BloodRide অপস গাড়ি বুক করেছে")
                            : d.voucher_approved_at
                              ? tx(
                                  ` - ride voucher approved${d.voucher_max_bdt ? ` (up to Tk ${d.voucher_max_bdt})` : ""}`,
                                  ` - রাইড ভাউচার অনুমোদিত${d.voucher_max_bdt ? ` (সর্বোচ্চ Tk ${d.voucher_max_bdt})` : ""}`,
                                )
                              : d.travel_mode === "self"
                                ? tx(" - travelling independently", " - নিজেই আসছেন")
                                : tx(" - waiting for a rider", " - রাইডারের অপেক্ষায়")}
                      </span>
                    </span>
                    <span className="pill-badge">
                      {DONOR_STAGE[d.mission_status]
                        ? tx(...DONOR_STAGE[d.mission_status])
                        : enumLabel("mission", d.mission_status, lang)}
                    </span>
                  </li>
                ))}
              </ul>
              {data.donors.some((d) => d.car_booked_at || d.voucher_approved_at) && (
                <div className="notice" style={{ marginTop: 12 }}>
                  {data.donors
                    .filter((d) => d.car_booked_at || d.voucher_approved_at)
                    .map((d) => (
                      <div key={d.mission_id}>
                        <b>{d.donor}:</b>{" "}
                        {d.car_booked_at
                          ? tx(
                              "No rider nearby - BloodRide Ops booked a car for this donor.",
                              "কাছে রাইডার না থাকায় BloodRide অপস এই রক্তদাতার জন্য গাড়ি বুক করেছে।",
                            )
                          : tx(
                              `Ops approved a ride voucher${d.voucher_max_bdt ? ` (up to Tk ${d.voucher_max_bdt})` : ""} for this donor.`,
                              `অপস এই রক্তদাতার জন্য রাইড ভাউচার${d.voucher_max_bdt ? ` (সর্বোচ্চ Tk ${d.voucher_max_bdt})` : ""} অনুমোদন করেছে।`,
                            )}
                      </div>
                    ))}
                </div>
              )}
            </section>
          )}

          {data.donors.some((d) => d.travel_mode === "escorted" || d.rider) && (
            <section className="card stack" style={{ marginTop: 20 }}>
              <div>
                <h2>{tx("Ride fare", "রাইডের ভাড়া")}</h2>
                <p className="small" style={{ marginTop: 4 }}>
                  {tx(
                    "Blood is always free. The family pays only the fixed rider escort fare, or a campus charity fund covers it.",
                    "রক্ত সবসময় বিনামূল্যে। পরিবার শুধু নির্দিষ্ট রাইডার ভাড়া দেয়, অথবা ক্যাম্পাস চ্যারিটি ফান্ড সেটি বহন করে।",
                  )}
                </p>
              </div>
              <ul className="divider-list">
                {data.donors.filter((d) => d.travel_mode === "escorted" || d.rider).map((d) => (
                  <li key={d.mission_id} className="stack">
                    <div className="spread">
                      <span>
                        <b className="tabular">Tk {d.fare_bdt}</b>
                        <span className="small" style={{ display: "block" }}>
                          {tx(`Escort for ${d.donor}`, `${d.donor}-এর জন্য রাইড`)}
                          {d.trx_id ? ` - Ref ${d.trx_id}` : ""}
                        </span>
                      </span>
                      {d.payment_status === "paid" || d.fare_payer === "charity_fund" ? (
                        <span className="pill-badge emerald">
                          {d.fare_payer === "charity_fund"
                            ? tx("Covered by charity fund", "চ্যারিটি ফান্ড বহন করেছে")
                            : tx(`Paid (${d.payment_method ?? "online"})`, `পরিশোধিত (${d.payment_method ?? "অনলাইন"})`)}
                        </span>
                      ) : (
                        <span className="pill-badge ochre">{tx("Unpaid", "বকেয়া")}</span>
                      )}
                    </div>
                    {d.payment_status !== "paid" && d.fare_payer !== "charity_fund" && (
                      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                        <button type="button" className="btn red sm" disabled={payBusy} onClick={() => startPay(d.mission_id, "bkash")}>
                          {tx("Pay with bKash", "বিকাশে পেমেন্ট")}
                        </button>
                        <button type="button" className="btn ghost sm" disabled={payBusy} onClick={() => startPay(d.mission_id, "nagad")}>
                          {tx("Pay with Nagad", "নগদে পেমেন্ট")}
                        </button>
                        <button type="button" className="btn ghost sm" disabled={payBusy} onClick={() => startPay(d.mission_id, "card")}>
                          {tx("Pay with Card", "কার্ডে পেমেন্ট")}
                        </button>
                        {data.needs_fare_help ? (
                          <span className="pill-badge ochre">
                            {tx("Charity fund requested", "চ্যারিটি ফান্ডে অনুরোধ করা হয়েছে")}
                          </span>
                        ) : (
                          <button type="button" className="btn ghost sm" disabled={fareHelpBusy} onClick={requestFareHelp}>
                            {fareHelpBusy
                              ? tx("Requesting...", "অনুরোধ পাঠানো হচ্ছে...")
                              : tx("Ask Campus Charity Fund", "ক্যাম্পাস চ্যারিটি ফান্ডে সহায়তা চান")}
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {checkout && (
                <div className="stack" style={{ paddingTop: 14, borderTop: "var(--hairline)", gap: 8 }}>
                  <b className="tabular">
                    {tx(
                      `Simulated ${checkout.method.toUpperCase()} checkout - Tk ${checkout.amount_bdt}`,
                      `সিমুলেটেড ${checkout.method.toUpperCase()} চেকআউট - Tk ${checkout.amount_bdt}`,
                    )}
                  </b>
                  <span className="small tabular">
                    {tx("Ref", "রেফ")}: {checkout.gateway_ref} - {tx("Provider", "প্রোভাইডার")}: {checkout.provider}
                  </span>
                  <div className="row" style={{ gap: 8 }}>
                    <button type="button" className="btn sm" disabled={payBusy} onClick={() => confirmSandbox("paid")}>{tx("Confirm payment", "পেমেন্ট নিশ্চিত করুন")}</button>
                    <button type="button" className="btn ghost sm" disabled={payBusy} onClick={() => confirmSandbox("failed")}>{tx("Simulate failure", "ব্যর্থতা সিমুলেট করুন")}</button>
                    <button type="button" className="btn ghost sm" disabled={payBusy} onClick={() => setCheckout(null)}>{tx("Cancel", "বাতিল")}</button>
                  </div>
                </div>
              )}
              {payMsg && (
                <p className={payMsg.warn ? "notice warn" : "notice ok"} role={payMsg.warn ? "alert" : "status"}>
                  {payMsg.text}
                </p>
              )}
              {data.donors.some((d) => d.car_booked_at || d.voucher_approved_at) && (
                <div className="notice" style={{ marginTop: 12 }}>
                  {data.donors
                    .filter((d) => d.car_booked_at || d.voucher_approved_at)
                    .map((d) => (
                      <div key={d.mission_id}>
                        <b>{d.donor}:</b>{" "}
                        {d.car_booked_at
                          ? tx(
                              "No rider nearby - BloodRide Ops booked a car for this donor.",
                              "কাছে রাইডার না থাকায় BloodRide অপস এই রক্তদাতার জন্য গাড়ি বুক করেছে।",
                            )
                          : tx(
                              `Ops approved a ride voucher${d.voucher_max_bdt ? ` (up to Tk ${d.voucher_max_bdt})` : ""} for this donor.`,
                              `অপস এই রক্তদাতার জন্য রাইড ভাউচার${d.voucher_max_bdt ? ` (সর্বোচ্চ Tk ${d.voucher_max_bdt})` : ""} অনুমোদন করেছে।`,
                            )}
                      </div>
                    ))}
                </div>
              )}
            </section>
          )}

          {(() => {
            const withRider = data.donors.find((d) => d.rider && ON_TRIP.includes(d.mission_status));
            if (!withRider) return null;
            const coming = COMING.includes(withRider.mission_status);
            return (
              <section className="stack" style={{ marginTop: 20 }}>
                <div className="spread">
                  <div>
                    <h2>{tx("Live rider route", "রাইডারের লাইভ রুট")}</h2>
                    <p className="small" style={{ marginTop: 4 }}>
                      {withRider.rider_lat
                        ? tx(
                            `Your rider was seen at ${formatClockTime(withRider.rider_seen_at)}.`,
                            `আপনার রাইডারকে ${formatClockTime(withRider.rider_seen_at)}-এ দেখা গেছে।`,
                          )
                        : !coming
                          ? tx("The rider is staying with your donor.", "রাইডার আপনার ডোনারের সঙ্গে আছেন।")
                          : tx(
                            "Your rider is on the way. The dot appears when their phone reports a position.",
                            "আপনার রাইডার পথে আছেন। ফোন থেকে লোকেশন এলে সবুজ বিন্দুটি দেখা যাবে।",
                          )}
                    </p>
                  </div>
                  {coming && withRider.route_minutes ? (
                    <span className="pill-badge tabular">
                      {tx(
                        `About ${withRider.route_minutes} ${withRider.route_minutes === 1 ? "minute" : "minutes"} by road`,
                        `সড়কপথে প্রায় ${withRider.route_minutes} মিনিট`,
                      )}
                    </span>
                  ) : null}
                </div>
                <Map
                  riderLat={withRider.rider_lat != null ? Number(withRider.rider_lat) : null}
                  riderLng={withRider.rider_lng != null ? Number(withRider.rider_lng) : null}
                  hospitalLat={Number(withRider.hospital_lat)}
                  hospitalLng={Number(withRider.hospital_lng)}
                  hospitalName={data.hospital}
                  bloodGroup={data.blood_group}
                  routeMinutes={withRider.route_minutes}
                  route={withRider.route}
                  label={tx("Your rider", "আপনার রাইডার")}
                />
                {!withRider.route && (
                  <p className="small">
                    {tx(
                      "Route line is hidden near the donor’s home for privacy.",
                      "গোপনীয়তার জন্য ডোনারের বাসার কাছাকাছি রুট লাইন দেখানো হয় না।",
                    )}
                  </p>
                )}
              </section>
            );
          })()}

          {searchOver && (
            <div className="notice warn" style={{ marginTop: 20 }}>
              <b>{tx("No donor has said yes yet.", "এখনো কোনো রক্তদাতা রাজি হননি।")}</b>{" "}
              {tx(
                "Alerts stay open, and anyone who accepts will appear here. Meanwhile, ask the hospital’s blood bank desk, and contact volunteer groups such as Sandhani or Badhan.",
                "অ্যালার্ট খোলা আছে, কেউ রাজি হলে এখানেই দেখা যাবে। এর মধ্যে হাসপাতালের ব্লাড ব্যাংক ডেস্কে খোঁজ নিন, আর সন্ধানী বা বাঁধনের মতো স্বেচ্ছাসেবী সংগঠনের সঙ্গে যোগাযোগ করুন।",
              )}
            </div>
          )}

          {data.donors.length > 0 && (
            <Thread
              token={token}
              closed={cancelled || rejected || expired || data.donors.every((d) => d.mission_status === "completed")}
              donors={data.donors.map((d) => ({ mission_id: d.mission_id, donor: d.donor }))}
            />
          )}
        </>
      )}

      <div className="card" style={{ marginTop: 20 }}>
        <div className="spread">
          <span className="small" style={{ maxWidth: 380 }}>
            {tx("Keep this private link. Anyone with it can see this request’s progress.", "এই ব্যক্তিগত লিংকটি গোপন রাখুন। যার হাতে এটা থাকবে, সে এই আবেদনের অগ্রগতি দেখতে পাবে।")}
          </span>
          <button type="button" className="btn ghost sm" onClick={copyLink}>
            {copied ? tx("Link copied", "লিংক কপি হয়েছে") : tx("Copy link", "লিংক কপি করুন")}
          </button>
        </div>
      </div>
    </main>
  );
}
