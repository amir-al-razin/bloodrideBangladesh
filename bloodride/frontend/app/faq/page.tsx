"use client";

import Link from "next/link";
import { useLang } from "@/lib/i18n";

// Plain-spoken answers aligned with live PostgreSQL invariants and safety rules.
const FAQS: { q: [string, string]; a: [string, string]; href?: string; link?: [string, string] }[] = [
  {
    q: ["What is BloodRide BD?", "BloodRide BD কী?"],
    a: [
      "A blood donation dispatch and escorted transport system designed for Dhaka. What you see here is a demonstration with sample data: no hospital or blood bank has partnered with it yet. A hospital verifies a request, we match an eligible donor nearby, and a vetted rider brings that donor to the blood bank and safely home again.",
      "ঢাকার জন্য তৈরি রক্তদান ব্যবস্থাপনা ও রাইডারসহ যাতায়াতের একটি সেবা। এখানে যা দেখছেন তা নমুনা তথ্য দিয়ে একটি প্রদর্শনী: কোনো হাসপাতাল বা ব্লাড ব্যাংক এখনো এর সঙ্গে যুক্ত হয়নি। হাসপাতাল আবেদন যাচাই করে, আমরা কাছের উপযুক্ত ডোনার খুঁজে দিই, আর যাচাই করা রাইডার তাঁকে ব্লাড ব্যাংকে নিয়ে গিয়ে নিরাপদে বাসায় পৌঁছে দেন।",
    ],
    href: "/request",
    link: ["I need blood", "আমার রক্ত দরকার"],
  },
  {
    q: ["Does my family need an account?", "পরিবারকে কি অ্যাকাউন্ট খুলতে হবে?"],
    a: [
      "No. Submit the request with a contact name, mobile number, blood component (Whole Blood, RCC, Plt Apheresis, or FFP), and a photo of the doctor's slip, then follow progress on a private tracking link.",
      "না। যোগাযোগের নাম, মোবাইল নম্বর, রক্তের উপাদান (হোল ব্লাড, RCC, প্লেটলেট অ্যাফেরেসিস বা FFP) আর ডাক্তারের স্লিপের ছবি দিয়ে আবেদন করুন, তারপর ব্যক্তিগত ট্র্যাকিং লিংকে অগ্রগতি দেখুন।",
    ],
  },
  {
    q: ["Why do you need the doctor's slip, and can it be reused?", "ডাক্তারের স্লিপ কেন লাগে, আর একই স্লিপ আবার ব্যবহার করা যাবে?"],
    a: [
      "No donor should ever be alerted for an unverified request. Every slip runs through SHA-256 exact duplicate blocking, 64-bit dHash perceptual near-duplicate checks, and OCR registry checks, then a human at the blood bank or a 24-7 Ops verifier must approve or reject it before a single alert goes out.",
      "যাচাই না হওয়া কোনো আবেদনের জন্য কোনো ডোনারকে অ্যালার্ট দেওয়া হয় না। প্রতিটি স্লিপ SHA-256 হুবহু ডুপ্লিকেট ব্লকিং, ৬৪-বিট dHash মিল-মিল যাচাই আর OCR রেজিস্ট্রি যাচাইয়ের মধ্য দিয়ে যায়, এরপর ব্লাড ব্যাংক বা ২৪-৭ অপস যাচাইকারীর একজন মানুষ অনুমোদন বা বাতিল না করা পর্যন্ত একটি অ্যালার্টও বেরোয় না।",
    ],
  },
  {
    q: ["What if the hospital already has matching blood on the shelf?", "হাসপাতালের শেলফে যদি মিলে যাওয়া রক্ত আগেই থাকে?"],
    a: [
      "During verification, blood bank staff check shelf stock first. If matching units are available, they issue Hospital Stock to the patient immediately and open a 24-hour replacement donor search instead of forcing an acute wait.",
      "যাচাইয়ের সময় ব্লাড ব্যাংকের স্টাফ আগে শেলফ স্টক দেখেন। মিলে যাওয়া ইউনিট থাকলে রোগীকে সঙ্গে সঙ্গে স্টক থেকে দেওয়া হয় এবং ২৪ ঘণ্টার রিপ্লেসমেন্ট ডোনার খোঁজ শুরু হয়, জরুরি অপেক্ষায় রাখা হয় না।",
    ],
    href: "/flow",
    link: ["See shelf-first flow", "শেলফ-আগে ফ্লো দেখুন"],
  },
  {
    q: ["How do community circles and Round 0 work?", "কমিউনিটি সার্কেল ও রাউন্ড ০ কীভাবে কাজ করে?"],
    a: [
      "Round 0 alerts a campus or blood-club community first only when the family enters a valid Circle Invite Code. Without a verified invite code, requests go straight to widening distance rings (5 km, 10 km, 20 km, 35 km) so nobody can spoof a community circle.",
      "পরিবার বৈধ সার্কেল ইনভাইট কোড দিলে তবেই রাউন্ড ০ আগে ক্যাম্পাস বা ব্লাড ক্লাব কমিউনিটিকে জানায়। যাচাই করা ইনভাইট কোড না থাকলে আবেদন সোজা দূরত্বের রাউন্ডে (৫, ১০, ২০, ৩৫ কিমি) যায়, তাই কেউ ভুয়া কমিউনিটি দাবি করতে পারে না।",
    ],
  },
  {
    q: ["Is my phone number shown to anyone?", "আমার ফোন নম্বর কি কেউ দেখতে পাবে?"],
    a: [
      "Never to the patient's family or to hospital staff. Families and donors coordinate through phone-filtered masked messages and a human Ops call relay. If you choose an escorted ride, only your assigned vetted rider sees a one-tap Call donor button strictly while heading to pick you up, and it disappears automatically once pickup is confirmed.",
      "রোগীর পরিবার বা হাসপাতালের স্টাফ কেউই দেখবেন না। পরিবার ও ডোনার ফোন-ফিল্টার করা মাস্কড বার্তা আর মানুষের চালানো অপস কল রিলের মাধ্যমে যোগাযোগ করেন। রাইডারসহ যাতায়াত বেছে নিলে শুধু আপনার নির্ধারিত যাচাই করা রাইডারই পিকআপে যাওয়ার সময় এক-ট্যাপ কল বোতাম দেখেন, আর পিকআপ নিশ্চিত হলেই সেটি নিজে নিজে হারিয়ে যায়।",
    ],
  },
  {
    q: ["How do the 4-digit pickup, arrival, and drop-off codes work?", "৪ সংখ্যার পিকআপ, আগমন ও ড্রপ-অফ কোড কীভাবে কাজ করে?"],
    a: [
      "The donor holds three separate 4-digit codes: a pickup_code verified by the rider inside a 300 m GPS geofence (with a 5-try lockout), an arrival_code verified by blood bank staff at the counter (unlocking rider Leg-1 payout), and a dropoff_code entered when the donor returns safely home inside a 350 m geofence (unlocking Leg-2 payout).",
      "ডোনারের কাছে তিনটি আলাদা ৪ সংখ্যার কোড থাকে: pickup_code রাইডার ৩০০ মিটার জিপিএস জিওফেন্সের ভেতরে যাচাই করেন (৫ বার ভুল হলে লক), arrival_code ব্লাড ব্যাংক কাউন্টারের স্টাফ যাচাই করেন (এতে রাইডারের ১ম ধাপের পেমেন্ট খোলে), আর dropoff_code ডোনার নিরাপদে বাসায় পৌঁছালে ৩৫০ মিটার জিওফেন্সের ভেতরে দেওয়া হয় (২য় ধাপের পেমেন্ট খোলে)।",
    ],
  },
  {
    q: ["How does the 90-day / 120-day medical rest work?", "৯০ দিন / ১২০ দিনের বিশ্রাম কীভাবে কাজ করে?"],
    a: [
      "Every donation advances the donor's next eligible date in PostgreSQL (90 days for men, 120 days for women). The database itself blocks alerts and accepts before that date, and stores only an eligibility verdict - never any medical answers or disease names.",
      "প্রতিটি রক্তদানে ডোনারের পরবর্তী যোগ্য তারিখ PostgreSQL-এ এগিয়ে যায় (পুরুষে ৯০ দিন, মহিলায় ১২০ দিন)। ওই তারিখের আগে অ্যালার্ট ও গ্রহণ ডেটাবেজ নিজেই আটকে রাখে, আর শুধু যোগ্যতার ফলাফল রাখা হয় - কোনো মেডিকেল উত্তর বা রোগের নাম কখনো নয়।",
    ],
  },
  {
    q: ["Who pays for the ride?", "রাইডের খরচ কে দেয়?"],
    a: [
      "Blood is always free: donors never pay and nobody is paid for giving blood. The family settles the fixed published ride fare (bKash, Nagad, or card), or a Campus Charity Fund sponsors the trip.",
      "রক্ত সবসময় বিনামূল্যে: ডোনার কিছু দেন না, রক্ত দেওয়ার জন্য কাউকে টাকাও দেওয়া হয় না। পরিবার নির্দিষ্ট প্রকাশিত রাইড ভাড়া দেয় (বিকাশ, নগদ বা কার্ডে), অথবা ক্যাম্পাস চ্যারিটি ফান্ড ট্রিপটি বহন করে।",
    ],
    href: "/request",
    link: ["Open request form", "আবেদনের ফর্ম খুলুন"],
  },
  {
    q: ["What if I accept and then cannot make it, or feel unwell afterward?", "রাজি হওয়ার পর যদি যেতে না পারি, বা পরে শরীর খারাপ লাগে?"],
    a: [
      "You can cancel from your alert screen with no penalty; PostgreSQL promotes the earliest eligible backup donor automatically or reopens matching. After donating, a DB-enforced 20-minute rest runs before your return ride unlocks, your A4 certificate and attendance letter appear on your page, and next day's check-in triggers a human Ops callback if you answer Unwell.",
      "অ্যালার্ট স্ক্রিন থেকে বিনা জরিমানায় বাতিল করতে পারেন; PostgreSQL নিজেই সবচেয়ে আগের উপযুক্ত ব্যাকআপ ডোনারকে সামনে আনে বা আবার খোঁজা চালু করে। রক্ত দেওয়ার পর ডেটাবেজ-নিয়ন্ত্রিত ২০ মিনিট বিশ্রাম শেষ হলে ফেরার রাইড খোলে, আপনার পেজে A4 সনদ ও উপস্থিতিপত্র দেখা যায়, আর পরদিনের খোঁজে \u2018শরীর খারাপ\u2019 বললে অপস টিম ফোন করে।",
    ],
  },
];

export default function FaqPage() {
  const { tx } = useLang();
  return (
    <main className="container narrow">
      <h1>{tx("Before you ask", "জিজ্ঞাসা করার আগে")}</h1>
      <p className="lead">
        {tx(
          "Short, verifiable answers to what families, donors, and hospital teams ask first. Every promise here is enforced in the database.",
          "পরিবার, ডোনার আর হাসপাতাল টিম প্রথমে যা জিজ্ঞেস করেন, তার সংক্ষিপ্ত ও যাচাইযোগ্য উত্তর। এখানকার প্রতিটি প্রতিশ্রুতি ডেটাবেজেই বাঁধা।",
        )}
      </p>

      <div className="card" style={{ marginTop: 24 }}>
        <ul className="divider-list">
          {FAQS.map((item) => (
            <li key={item.q[0]}>
              <details>
                <summary
                  style={{
                    cursor: "pointer",
                    fontWeight: 600,
                    fontSize: "1rem",
                    minHeight: 44,
                    display: "flex",
                    alignItems: "center",
                    color: "var(--ink)",
                  }}
                >
                  {tx(item.q[0], item.q[1])}
                </summary>
                <p style={{ marginTop: 8, color: "var(--ink-2)", maxWidth: "60ch" }}>{tx(item.a[0], item.a[1])}</p>
                {item.href && item.link && (
                  <Link className="btn ghost sm" href={item.href} style={{ marginTop: 12 }}>
                    {tx(item.link[0], item.link[1])}
                  </Link>
                )}
              </details>
            </li>
          ))}
        </ul>
      </div>

      <div className="spread" style={{ marginTop: 28 }}>
        <span className="small">
          {tx("Still unsure? Read the 8-stage system flow or scan a ward poster.", "এখনো সন্দেহ আছে? ৮ ধাপের সিস্টেম ফ্লো দেখুন বা ওয়ার্ডের পোস্টার স্ক্যান করুন।")}
        </span>
        <div className="row">
          <Link className="btn ghost" href="/flow">{tx("System flow", "সিস্টেম ফ্লো")}</Link>
          <Link className="btn red" href="/request">{tx("Request blood", "রক্তের আবেদন")}</Link>
        </div>
      </div>
    </main>
  );
}
