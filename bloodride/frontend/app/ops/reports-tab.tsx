"use client";

import { useLang } from "@/lib/i18n";
import { Table } from "./live-tab";
import type { Reports } from "./types";

const REPORTS_META: [string, string, string][] = [
  [
    "approval_wait",
    "1. How long a blood bank takes to decide (median minutes)",
    "If a hospital’s median wait sits above 10 minutes, call its blood bank contact or verify overdue slips from Ops.",
  ],
  [
    "unfilled",
    "2. Requests per circle, and how many were filled",
    "Where still searching or cancelled stays high for a circle, run a community drive to recruit more active donors.",
  ],
  [
    "circle_yield",
    "3. Of the donors we alerted in a circle, how many said yes",
    "Recruit where accepted % is strong; where many donors are alerted but few say yes, remind members to update availability.",
  ],
  [
    "referrals",
    "4. The referral chain, and the donations that came from it",
    "Thank top inviters and ask them to help seed new circles; never tell an inviter whether a specific invitee donated.",
  ],
  [
    "rider_fares",
    "5. What each rider completed and what they are owed",
    "Settle fares in BDT for completed trips on payday, and call any rider with an open trip that has not closed.",
  ],
];

const REPORTS_BN: Record<string, { title: string; hint: string }> = {
  approval_wait: {
    title: "১. ব্লাড ব্যাংক সিদ্ধান্ত নিতে কত সময় নেয় (মিডিয়ান মিনিট)",
    hint: "কোনো হাসপাতালের মিডিয়ান অপেক্ষা ১০ মিনিটের বেশি হলে তার ব্লাড ব্যাংক যোগাযোগে ফোন করুন, অথবা অপস থেকে দেরি হওয়া স্লিপ যাচাই করুন।",
  },
  unfilled: {
    title: "২. সার্কেল অনুযায়ী আবেদন, আর কতগুলো পূরণ হয়েছে",
    hint: "কোনো সার্কেলে খোঁজা বা বাতিল বেশি থাকলে ওই কমিউনিটিতে সক্রিয় ডোনার খোঁজার ড্রাইভ চালান।",
  },
  circle_yield: {
    title: "৩. সার্কেলে যাদের জানানো হয়েছে, তাদের কতজন রাজি হয়েছেন",
    hint: "যেখানে রাজির হার ভালো সেখানে খোঁজ বাড়ান; যেখানে অনেককে জানানো হয় কিন্তু কম রাজি হন, সদস্যদের প্রস্তুতির তথ্য হালনাগাদ করতে বলুন।",
  },
  referrals: {
    title: "৪. রেফারেলের শিকল, আর তা থেকে আসা রক্তদান",
    hint: "সবচেয়ে বেশি আমন্ত্রণকারীদের ধন্যবাদ দিন ও নতুন সার্কেল গড়তে সাহায্য চান; কোনো আমন্ত্রণকারীকে কখনো বলবেন না তাঁর আমন্ত্রিত কেউ রক্ত দিয়েছেন কিনা।",
  },
  rider_fares: {
    title: "৫. প্রত্যেক রাইডার কী সম্পন্ন করেছেন আর কত পাওনা",
    hint: "পেমেন্টের দিনে সম্পন্ন ট্রিপের ভাড়া টাকায় মিটিয়ে দিন, আর যে রাইডারের ট্রিপ বন্ধ হয়নি তাঁকে ফোন করুন।",
  },
};

export default function ReportsTab({ reports, topMargin }: { reports: Reports | null; topMargin?: number }) {
  const { lang, tx } = useLang();

  return (
    <section>
      <h2 style={{ marginTop: topMargin ?? 0 }}>{tx("The five reports", "পাঁচটি রিপোর্ট")}</h2>
      {REPORTS_META.map(([key, title, hint]) => (
        <section className="card stack" key={key} style={{ marginTop: 16 }}>
          <h3>{lang === "bn" ? REPORTS_BN[key].title : title}</h3>
          <Table rows={reports?.[key] ?? []} />
          <p className="small" style={{ borderTop: "var(--hairline)", paddingTop: 10 }}>
            {lang === "bn" ? REPORTS_BN[key].hint : hint}
          </p>
        </section>
      ))}
    </section>
  );
}
