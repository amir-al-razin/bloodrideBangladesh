"use client";

import Link from "next/link";
import { when, type Hospital, type OpsAttentionItem } from "@/lib/api";
import { componentLabelLang, useLang } from "@/lib/i18n";
import type { OpsCallFn } from "./types";

const URGENT_KINDS = new Set(["late_approval", "no_rider", "unwell_donor", "code_locked", "stalled_trip"]);

const KIND: Record<string, [string, string]> = {
  late_approval: ["Waiting for a decision (escalated)", "সিদ্ধান্তের অপেক্ষা, এস্কেলেটেড"],
  no_rider: ["No rider took the trip", "কোনো রাইডার ট্রিপ নেননি"],
  stalled_trip: ["Trip stopped moving", "ট্রিপ এগোচ্ছে না"],
  unwell_donor: ["Donor felt unwell", "ডোনারের শরীর খারাপ"],
  call_waiting: ["Somebody asked for a phone call", "কেউ ফোন কলে অনুরোধ করেছেন"],
  blocked_number: ["Number blocked", "নম্বর ব্লক করা"],
  code_locked: ["Arrival/pickup code locked (BR039)", "আগমন/পিকআপ কোড লক (BR039)"],
  collusion_pair: ["Repeated pair alert (collusion review)", "বারবার একই জোড়া, যাচাই দরকার"],
  tele_recruit_needed: ["Tele-recruitment needed", "ফোনে খোঁজা দরকার"],
  fare_help: ["Family asked for fare help", "পরিবার ভাড়া সহায়তা চেয়েছে"],
  gps_bypass: ["Trip code accepted without rider GPS", "রাইডারের জিপিএস ছাড়াই ট্রিপ কোড গৃহীত"],
};

// The attention list is written by a database view, so its sentence is English. Ops reads this in
// Bangla too, so the sentence is rebuilt here from the kind and the id it already carries.
function attentionWhat(it: OpsAttentionItem, lang: string, hospital: string | undefined): string {
  if (lang !== "bn") return it.what;
  const place = it.hospital_name ?? hospital;
  const at = place ? ` (${place})` : "";
  const requestId = it.request_id ?? it.id;
  switch (it.kind) {
    case "late_approval":
      return `আবেদন #${it.id}${at} সিদ্ধান্ত ছাড়া অপেক্ষা করছে`;
    case "no_rider":
      return `মিশন ${it.id}-এ ৫ মিনিটের বেশি সময় ধরে কোনো রাইডার নেই`;
    case "stalled_trip":
      return `মিশন ${it.id} ২০ মিনিট ধরে এগোচ্ছে না`;
    case "unwell_donor":
      return "রক্তদানের পর একজন ডোনার শরীর খারাপ বলেছেন";
    case "call_waiting":
      return "কেউ ফোন কলে অনুরোধ করেছেন, নম্বরটি কল তালিকায় আছে";
    case "blocked_number":
      return "রিপোর্টের পর এই নম্বরটি ব্লক করা হয়েছে";
    case "code_locked":
      return "আগমন বা পিকআপ কোড ৫ বার ভুল হয়েছে (BR039)";
    case "collusion_pair":
      return "একই জোড়া বারবার এসেছে, যাচাই দরকার";
    case "tele_recruit_needed": {
      const what = it.component ? ` ${componentLabelLang(it.component, "bn")}` : "";
      return `আবেদন #${requestId}${at} - ${it.blood_group ?? ""}${what} ফোনে ডোনার খোঁজা দরকার`;
    }
    case "fare_help":
      return `আবেদন #${requestId}${at} - পরিবার রাইডের ভাড়া বহনের অনুরোধ করেছে`;
    case "gps_bypass":
      return `মিশন ${it.id}-এ দূরত্ব যাচাই হয়নি, রাইডারের লোকেশন পাওয়া যায়নি`;
    default:
      return it.what;
  }
}

function HumanRow({
  item,
  onResolve,
}: {
  item: OpsAttentionItem;
  onResolve: (kind: string, id: number) => Promise<void>;
}) {
  const { tx } = useLang();
  const numbers = [item.phone, item.other_phone].filter((p): p is string => Boolean(p));
  return (
    <div className="row" style={{ gap: 8 }}>
      {numbers.map((phone, index) => (
        <a key={`${phone}-${index}`} className="btn ghost sm tabular" href={`tel:${phone}`}>
          {tx("Call", "কল")} {phone}
        </a>
      ))}
      <button type="button" className="btn sm" onClick={() => onResolve(item.kind, item.id)}>
        {tx("Mark called & resolve", "কল করা হয়েছে, সম্পন্ন করুন")}
      </button>
    </div>
  );
}

export default function AttentionTab({
  attention,
  hospitals,
  call,
  onResolve,
}: {
  attention: { count: number; items: OpsAttentionItem[] } | null;
  hospitals: Hospital[];
  call: OpsCallFn;
  onResolve: (kind: string, id: number) => Promise<void>;
}) {
  const { lang, tx } = useLang();

  function ask(en: string, bn: string): boolean {
    return confirm(tx(en, bn));
  }

  return (
    <section>
      <h2>{tx("Needs a human", "সহায়তা দরকার")} {attention && attention.count > 0 && <span className="count">{attention.count}</span>}</h2>
      {attention?.items.length === 0 && (
        <p className="card soft" style={{ marginTop: 12 }}>
          {tx("Nothing needs chasing right now.", "এখন তাড়া করার মতো কিছু নেই।")}
        </p>
      )}
      {attention?.items.map((it) => {
        const isUrgent = URGENT_KINDS.has(it.kind);
        return (
          <article className={`${isUrgent ? "dark-card" : "card"} stack`} key={`${it.kind}-${it.id}`} style={{ marginTop: 12 }}>
            <div className="spread">
              <span>
                <b>{KIND[it.kind] ? tx(KIND[it.kind][0], KIND[it.kind][1]) : it.kind}</b>
                <span className="small" style={{ display: "block" }}>
                  {attentionWhat(it, lang, hospitals.find((h) => h.hospital_id === it.hospital_id)?.name)}
                </span>
              </span>
              <span className="pill-badge ochre tabular">{when(it.since)}</span>
            </div>

            {it.kind === "late_approval" && (
              <div className="row" style={{ gap: 8 }}>
                <Link className="btn ghost sm" href={`/staff?request=${it.id}`}>
                  {tx("Open the slip", "স্লিপটি খুলুন")}
                </Link>
                <button
                  type="button"
                  className="btn red sm"
                  onClick={() =>
                    !ask(
                      "Approve this slip from the Ops desk without opening it? Every alerted donor is told when you do.",
                      "স্লিপটি না খুলেই অপস ডেস্ক থেকে অনুমোদন দেবেন? অনুমোদন দিলেই সব ডোনারকে জানানো হবে।",
                    )
                      ? undefined
                      : call(
                          `/api/ops/requests/${it.id}/verify`,
                          { approve: true },
                          tx(
                            `Request #${it.id} verified by Ops duty and donors alerted.`,
                            `অপস ডিউটি থেকে আবেদন #${it.id} যাচাই হয়েছে, ডোনারদের জানানো হয়েছে।`,
                          ),
                        )
                  }
                >
                  {tx("Ops Verify & Alert Donors", "অপস যাচাই ও ডোনার অ্যালার্ট")}
                </button>
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() =>
                    call(
                      `/api/ops/requests/${it.id}/verify`,
                      { approve: false },
                      tx(`Request #${it.id} rejected by Ops duty.`, `অপস ডিউটি আবেদন #${it.id} বাতিল করেছে।`),
                    )
                  }
                >
                  {tx("Reject", "বাতিল করুন")}
                </button>
              </div>
            )}

            {it.kind === "no_rider" && (
              <div className="row" style={{ gap: 8 }}>
                <button
                  type="button"
                  className="btn sm"
                  onClick={() =>
                    call(
                      `/api/ops/missions/${it.id}/voucher`,
                      {},
                      tx(
                        `CNG/car voucher approved for mission #${it.id}.`,
                        `মিশন #${it.id}-এর সিএনজি/কার ভাউচার অনুমোদিত হয়েছে।`,
                      ),
                    )
                  }
                >
                  {tx("Approve CNG/Car Voucher", "সিএনজি/কার ভাউচার অনুমোদন")}
                </button>
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() =>
                    call(
                      `/api/ops/missions/${it.id}/car`,
                      {},
                      tx(`Car booked for mission #${it.id}.`, `মিশন #${it.id}-এর জন্য গাড়ি বুক হয়েছে।`),
                    )
                  }
                >
                  {tx("Book and pay for a car", "গাড়ি বুক করে ভাড়া দিন")}
                </button>
              </div>
            )}

            {it.kind === "blocked_number" && (
              <div className="spread">
                <span className="small">
                  {tx(
                    "Blocked automatically by two reports. The reports stay on record either way.",
                    "দুটি অভিযোগে নিজে নিজেই ব্লক হয়েছে। অভিযোগ যেভাবেই হোক নথিতে থাকবে।",
                  )}
                </span>
                <button type="button" className="btn ghost sm" onClick={() => call(`/api/ops/numbers/${it.id}/unblock`, {}, tx("Number unblocked.", "নম্বরটি ব্লকমুক্ত হয়েছে।"))}>
                  {tx("Unblock", "ব্লক সরান")}
                </button>
              </div>
            )}

            {it.kind === "code_locked" && (
              <div className="spread" style={{ paddingTop: 10, borderTop: "1px solid rgba(255, 255, 255, 0.14)" }}>
                <span className="small">
                  {tx(
                    `5 failed code attempts on mission #${it.id}. Call the donor and rider/staff to verify identity.`,
                    `মিশন #${it.id}-এ ৫ বার ভুল কোড। ডোনার ও রাইডার/স্টাফকে ফোন করে পরিচয় যাচাই করুন।`,
                  )}
                </span>
                <div className="row" style={{ gap: 8 }}>
                  {it.phone && (
                    <a className="btn ghost sm tabular" href={`tel:${it.phone}`}>
                      {tx("Call", "কল")} {it.phone}
                    </a>
                  )}
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() =>
                      call(
                        `/api/ops/missions/${it.mission_id ?? it.id}/unlock-code`,
                        {},
                        tx(
                          "PIN unlocked. Tell the donor or rider to try the four digits again.",
                          "পিন ব্লকমুক্ত হয়েছে। ডোনার বা রাইডারকে আবার চারটি সংখ্যা চেষ্টা করতে বলুন।",
                        ),
                      )
                    }
                  >
                    {tx("Unlock PIN", "পিন ব্লকমুক্ত করুন")}
                  </button>
                </div>
              </div>
            )}

            {it.kind === "fare_help" && (
              <div className="spread" style={{ paddingTop: 10, borderTop: "var(--hairline)" }}>
                <span className="small">
                  {tx(
                    `Request #${it.request_id ?? it.id} asked for help with the ride fare. Sponsor it from a charity fund, or call the family back.`,
                    `আবেদন #${it.request_id ?? it.id} রাইডের ভাড়ায় সহায়তা চেয়েছে। চ্যারিটি ফান্ড থেকে ভাড়া বহন করুন, অথবা পরিবারকে ফোন করুন।`,
                  )}
                </span>
                <div className="row" style={{ gap: 8 }}>
                  {it.phone && (
                    <a className="btn ghost sm tabular" href={`tel:${it.phone}`}>
                      {tx("Call", "কল")} {it.phone}
                    </a>
                  )}
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() =>
                      ask(
                        "Spend a campus charity fund on this family's fare?",
                        "এই পরিবারের ভাড়া ক্যাম্পাস চ্যারিটি ফান্ড থেকে দেবেন?",
                      ) &&
                      call(
                        `/api/ops/requests/${it.request_id ?? it.id}/sponsor-fare`,
                        {},
                        tx("The fare is covered by a charity fund.", "ভাড়া চ্যারিটি ফান্ড থেকে বহন করা হয়েছে।"),
                      )
                    }
                  >
                    {tx("Sponsor fare", "ভাড়া বহন করুন")}
                  </button>
                </div>
              </div>
            )}

            {it.kind === "collusion_pair" && (
              <div className="spread" style={{ paddingTop: 10, borderTop: "var(--hairline)" }}>
                <span className="small">{tx("Repeated donor-rider pairing flagged for audit review.", "বারবার একই ডোনার-রাইডার জোড়া, অডিটের জন্য চিহ্নিত।")}</span>
                <span className="pill-badge ochre">{tx("Collusion alert", "সন্দেহজনক জোড়া")}</span>
              </div>
            )}

            {it.kind === "unwell_donor" && (
              <div className="stack" style={{ gap: 8 }}>
                <span className="small">{tx("Call the donor today. Nothing here is public.", "আজই ডোনারকে ফোন করুন। এখানকার কিছুই প্রকাশ্যে যায় না।")}</span>
                <HumanRow item={it} onResolve={onResolve} />
              </div>
            )}
            {it.kind === "collusion_pair" && (
              <HumanRow item={it} onResolve={onResolve} />
            )}
            {it.kind === "tele_recruit_needed" && (
              <div className="stack" style={{ gap: 8 }}>
                <span className="small">
                  {tx(
                    "Call the candidates in the tele-recruitment queue, then mark this done.",
                    "ফোনে খোঁজার সারির প্রার্থীদের কল করুন, তারপর এটি সম্পন্ন করুন।",
                  )}
                </span>
                <HumanRow item={it} onResolve={onResolve} />
              </div>
            )}
            {it.kind === "gps_bypass" && (
              <div className="stack" style={{ gap: 8 }}>
                <span className="small">
                  {tx("The distance check could not run. Confirm with the donor by phone.", "দূরত্ব যাচাই করা যায়নি। ফোনে ডোনারের কাছ থেকে নিশ্চিত হোন।")}
                </span>
                <HumanRow item={it} onResolve={onResolve} />
              </div>
            )}
            {it.kind === "stalled_trip" && (
              <div className="stack" style={{ gap: 8 }}>
                <span className="small">{tx("Chase the rider on the phone.", "ফোনে রাইডারের খোঁজ নিন।")}</span>
                <HumanRow item={it} onResolve={onResolve} />
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}
