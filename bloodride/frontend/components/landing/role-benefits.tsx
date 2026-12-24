"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useLang } from "@/lib/i18n";

type RoleId = "family" | "donor" | "rider" | "staff" | "ops" | "leader";
type Bi = [string, string];

type RoleData = {
  id: RoleId;
  tab: Bi;
  badge: Bi;
  metric: Bi;
  metricNote: Bi;
  headline: Bi;
  summary: Bi;
  ctaLabel: Bi;
  ctaHref: string;
  benefits: {
    icon: "shield" | "clock" | "lock" | "route" | "heart" | "check" | "phone" | "wallet" | "users" | "eye";
    title: Bi;
    body: Bi;
  }[];
  steps: {
    title: Bi;
    detail: Bi;
  }[];
};

const ROLES: RoleData[] = [
  {
    id: "family",
    tab: ["Family / Patient", "পরিবার / রোগী"],
    badge: ["For families", "পরিবারের জন্য"],
    metric: ["No login", "লগইন নেই"],
    metricNote: ["Private tracking link only", "শুধু ব্যক্তিগত ট্র্যাকিং লিংক"],
    headline: [
      "One honest request instead of a hundred panicked calls.",
      "একশোটি আতঙ্কিত ফোনের বদলে একটি পরিষ্কার আবেদন।",
    ],
    summary: [
      "Submit the doctor's slip once. A real person at the blood bank checks it, looks at shelf stock first, and arranges an escorted donor to the hospital.",
      "ডাক্তারের স্লিপ একবার দিন। ব্লাড ব্যাংকের একজন মানুষ সেটি যাচাই করেন, আগে শেলফ স্টক দেখেন, আর রাইডারসহ ডোনারকে হাসপাতালে পৌঁছে দেওয়ার ব্যবস্থা করেন।",
    ],
    ctaLabel: ["Send a request", "আবেদন পাঠান"],
    ctaHref: "/request",
    benefits: [
      {
        icon: "shield",
        title: ["No account or password needed", "অ্যাকাউন্ট বা পাসওয়ার্ড লাগে না"],
        body: [
          "Just share the patient name, contact number, blood group, and doctor's slip photo. Follow every step on one private link.",
          "শুধু রোগীর নাম, যোগাযোগের নম্বর, রক্তের গ্রুপ আর ডাক্তারের স্লিপের ছবি দিন। একটি ব্যক্তিগত লিংকেই প্রতিটি ধাপ দেখুন।",
        ],
      },
      {
        icon: "check",
        title: ["Shelf stock checked first", "আগে শেলফ স্টক দেখা হয়"],
        body: [
          "If the blood bank already has your group on the shelf, staff issue it right away and open a 24-hour replacement search.",
          "ব্লাড ব্যাংকের শেলফে আপনার গ্রুপের রক্ত থাকলে স্টাফ সঙ্গে সঙ্গে সেটি দিয়ে দেন এবং ২৪ ঘণ্টার রিপ্লেসমেন্ট খোঁজ চালু করেন।",
        ],
      },
      {
        icon: "wallet",
        title: ["Fixed ride fare or charity help", "নির্দিষ্ট ভাড়া বা ফান্ড সহায়তা"],
        body: [
          "Blood is always free. You only pay the fixed ride fare, or ask a campus charity fund to cover the trip when money is tight.",
          "রক্ত সবসময় বিনামূল্যে। আপনি শুধু নির্দিষ্ট রাইড ভাড়া দেন, অথবা টানাটানি থাকলে ক্যাম্পাস চ্যারিটি ফান্ডের সহায়তা চাইতে পারেন।",
        ],
      },
      {
        icon: "lock",
        title: ["Safe, broker-free coordination", "দালালমুক্ত ও নিরাপদ যোগাযোগ"],
        body: [
          "Chat through masked messages and a human ops call relay. Every slip is human-checked so fake requests never waste donor time.",
          "মাস্কড বার্তা ও অপস কল রিলের মাধ্যমে কথা বলুন। প্রতিটি স্লিপ মানুষ যাচাই করে, তাই ভুয়া আবেদন কখনো ডোনারের সময় নষ্ট করে না।",
        ],
      },
    ],
    steps: [
      {
        title: ["Upload the slip", "স্লিপ আপলোড করুন"],
        detail: ["Fill the short form and snap the doctor's note.", "ছোট ফর্ম পূরণ করে ডাক্তারের স্লিপের ছবি দিন।"],
      },
      {
        title: ["Hospital approves", "হাসপাতাল অনুমোদন দেয়"],
        detail: ["Staff issue shelf stock or alert nearby donors.", "স্টাফ শেলফ স্টক দেন বা কাছের ডোনারদের জানান।"],
      },
      {
        title: ["Track live arrival", "লাইভ আসা দেখুন"],
        detail: ["Watch pickup, arrival, and completion on your link.", "আপনার লিংকেই পিকআপ, পৌঁছানো ও শেষ হওয়া দেখুন।"],
      },
    ],
  },
  {
    id: "donor",
    tab: ["Donor", "রক্তদাতা"],
    badge: ["For donors", "রক্তদাতাদের জন্য"],
    metric: ["0 BDT", "০ টাকা"],
    metricNote: ["Blood is always free, never sold", "রক্ত সবসময় বিনামূল্যে, বিক্রি হয় না"],
    headline: [
      "Your only job is to give blood. We handle the road.",
      "আপনার একমাত্র কাজ রক্ত দেওয়া। যাতায়াতের দায়িত্ব আমাদের।",
    ],
    summary: [
      "No random midnight calls, no rickshaw hunting after donating, and no medical details stored. Just quiet alerts when you are truly ready.",
      "মাঝরাতে অচেনা ফোন নেই, রক্তদানের পর রিকশা খোঁজা নেই, আর কোনো রোগের তথ্যও জমা থাকে না। আপনি প্রস্তুত থাকলেই শুধু অ্যালার্ট পাবেন।",
    ],
    ctaLabel: ["Open donor page", "ডোনার পেজ খুলুন"],
    ctaHref: "/donor",
    benefits: [
      {
        icon: "clock",
        title: ["Rest rules enforced automatically", "বিশ্রামের নিয়ম নিজেই মানে"],
        body: [
          "You only get alerts after your 90-day (men) or 120-day (women) rest ends, and always inside your chosen distance and weekly limit.",
          "পুরুষের ৯০ দিন বা নারীর ১২০ দিনের বিশ্রাম শেষ হলেই শুধু অ্যালার্ট আসে, তাও আপনার বেছে নেওয়া দূরত্ব ও সাপ্তাহিক সীমার মধ্যে।",
        ],
      },
      {
        icon: "route",
        title: ["Ride home even if turned away", "ফিরে এলেও বাসায় ফেরার রাইড"],
        body: [
          "If the counter marks 'Not today' after you rode in, your promised ride home still runs. After donating, you rest 20 minutes first.",
          "হাসপাতালে আসার পর কাউন্টার 'আজ নয়' বললেও আপনার ফেরার রাইড চালু থাকে। রক্ত দিলে আগে ২০ মিনিট বিশ্রাম নিশ্চিত হয়।",
        ],
      },
      {
        icon: "phone",
        title: ["Your number stays shielded", "আপনার নম্বর আড়ালেই থাকে"],
        body: [
          "Families never see your phone number. Your assigned rider sees a call button only while coming to pick you up, then it disappears.",
          "পরিবার কখনো আপনার নম্বর দেখে না। নির্ধারিত রাইডার শুধু পিকআপে আসার সময় কল বোতাম দেখেন, এরপর সেটি নিজেই হারিয়ে যায়।",
        ],
      },
      {
        icon: "heart",
        title: ["Zero money, full dignity", "টাকা নয়, পূর্ণ সম্মান"],
        body: [
          "You never pay and are never paid for blood. You get an A4 certificate, an attendance letter, and a next-day check-in call if unwell.",
          "আপনি কখনো টাকা দেন না, নেনও না। আপনি পান A4 সনদ, উপস্থিতিপত্র, আর পরদিন শরীর খারাপ লাগলে অপস টিমের খোঁজখবরের কল।",
        ],
      },
    ],
    steps: [
      {
        title: ["Say yes once", "একবার হ্যাঁ বলুন"],
        detail: ["Accept an alert that matches your time and area.", "সময় ও এলাকার সঙ্গে মিললে অ্যালার্টটি গ্রহণ করুন।"],
      },
      {
        title: ["Share pickup code", "পিকআপ কোড দিন"],
        detail: ["Give the 4-digit code only when the rider arrives.", "রাইডার সামনে এলেই শুধু ৪ সংখ্যার কোডটি দিন।"],
      },
      {
        title: ["Rest and ride home", "বিশ্রাম নিয়ে ফিরুন"],
        detail: ["Rest 20 minutes at the bank, then return safely.", "২০ মিনিট বিশ্রাম নিয়ে নিরাপদে বাসায় ফিরে যান।"],
      },
    ],
  },
  {
    id: "rider",
    tab: ["Rider", "রাইডার"],
    badge: ["For riders", "রাইডারদের জন্য"],
    metric: ["2x protected", "২ ধাপে সুরক্ষা"],
    metricNote: ["Leg 1 and Leg 2 payouts code-locked", "আসা ও যাওয়ার পেমেন্ট কোডে সুরক্ষিত"],
    headline: [
      "Clear trips, protected pay, and zero guesswork.",
      "স্পষ্ট ট্রিপ, সুরক্ষিত ভাড়া, আর কোনো ঝামেলা নেই।",
    ],
    summary: [
      "Every trip is one donor at a time with verified pickup and drop-off codes, so disputes never happen and both legs of your ride are protected.",
      "একবারে একজন ডোনারের ট্রিপ, পিকআপ ও ড্রপ-অফ কোডে যাচাইকৃত। তাই কোনো ভুল বোঝাবুঝি হয় না, আর আসা-যাওয়া দুই ধাপের ভাড়াই সুরক্ষিত থাকে।",
    ],
    ctaLabel: ["Open rider app", "রাইডার অ্যাপ খুলুন"],
    ctaHref: "/rider",
    benefits: [
      {
        icon: "wallet",
        title: ["Two-stage payout protection", "দুই ধাপে নিশ্চিত পেমেন্ট"],
        body: [
          "Hospital arrival code unlocks Leg 1 payout right away. Safe drop-off code unlocks Leg 2 after the donor reaches home.",
          "হাসপাতালে পৌঁছানোর কোড দিলেই ১ম ধাপের পেমেন্ট খোলে। ডোনার নিরাপদে বাসায় পৌঁছালে ড্রপ-অফ কোডে ২য় ধাপের পেমেন্ট খোলে।",
        ],
      },
      {
        icon: "phone",
        title: ["Call only during pickup", "শুধু পিকআপের সময় কল"],
        body: [
          "You receive a one-tap call button strictly after accepting and before confirming pickup, so you never have to text while riding.",
          "ট্রিপ নেওয়ার পর পিকআপ নিশ্চিত করার আগ পর্যন্তই এক-ট্যাপ কল বোতাম থাকে, তাই গাড়ি চালাতে চালাতে মেসেজ লিখতে হয় না।",
        ],
      },
      {
        icon: "shield",
        title: ["Built-in safety checklist", "প্রতি ট্রিপে নিরাপত্তা চেকলিস্ট"],
        body: [
          "Confirm an extra helmet and charged phone before starting. Only one active trip is allowed at a time so rides stay calm.",
          "শুরুর আগে অতিরিক্ত হেলমেট ও ফোনের চার্জ নিশ্চিত করুন। একবারে শুধু একটি ট্রিপ চলে, তাই কোনো তাড়াহুড়ো থাকে না।",
        ],
      },
      {
        icon: "lock",
        title: ["Codes prove every handover", "প্রতিটি ধাপ কোডে প্রমাণিত"],
        body: [
          "The donor holds the pickup and drop-off codes. Entering them inside the pickup/drop-off zone protects both you and the donor.",
          "পিকআপ ও ড্রপ-অফ কোড ডোনারের কাছে থাকে। নির্ধারিত এলাকার ভেতরে কোড দিলেই দুজনের নিরাপত্তা প্রমাণিত থাকে।",
        ],
      },
    ],
    steps: [
      {
        title: ["Accept one trip", "একটি ট্রিপ নিন"],
        detail: ["Tick the helmet checklist and head to pickup.", "হেলমেট চেকলিস্ট টিক দিয়ে পিকআপের দিকে যান।"],
      },
      {
        title: ["Escort to blood bank", "ব্লাড ব্যাংকে পৌঁছান"],
        detail: ["Verify pickup code, then wait while they donate.", "পিকআপ কোড যাচাই করে রক্তদানের সময় অপেক্ষা করুন।"],
      },
      {
        title: ["Drop home safely", "নিরাপদে বাসায় নামান"],
        detail: ["After rest ends, verify drop-off code to finish.", "বিশ্রাম শেষে ড্রপ-অফ কোড দিয়ে ট্রিপ শেষ করুন।"],
      },
    ],
  },
  {
    id: "staff",
    tab: ["Hospital Staff", "হাসপাতাল স্টাফ"],
    badge: ["For blood banks", "ব্লাড ব্যাংকের জন্য"],
    metric: ["3 taps", "৩টি বাটন"],
    metricNote: ["Donated · Not today · Can't accept", "রক্ত দিয়েছেন · আজ নয় · নেওয়া যাবে না"],
    headline: [
      "Verify slips cleanly. Never type a medical reason.",
      "স্লিপ যাচাই করুন সহজে। কোনো রোগের কারণ লিখতে হয় না।",
    ],
    summary: [
      "Your desk handles only what a hospital should: checking real slips, managing shelf stock, confirming donor arrival codes, and recording one verdict.",
      "আপনার ডেস্কে শুধু জরুরি কাজটুকুই থাকে: আসল স্লিপ যাচাই, শেলফ স্টক দেওয়া, ডোনারের আগমন কোড দেখা, আর একটি ফলাফল বাটন চাপা।",
    ],
    ctaLabel: ["Open hospital desk", "হাসপাতাল ডেস্ক খুলুন"],
    ctaHref: "/staff",
    benefits: [
      {
        icon: "check",
        title: ["Human slip approval gate", "মানুষের হাতে স্লিপ যাচাই"],
        body: [
          "No donor alert ever leaves the system until a real staff member inspects the doctor's slip and taps Approve.",
          "ডাক্তারের স্লিপ দেখে একজন স্টাফ অনুমোদন না দেওয়া পর্যন্ত কোনো ডোনারের কাছে অ্যালার্ট যায় না।",
        ],
      },
      {
        icon: "clock",
        title: ["Shelf-first stock workflow", "শেলফ স্টক আগে দেওয়ার সুবিধা"],
        body: [
          "Issue matching blood right from your shelf and automatically start a 24-hour replacement donor search in one step.",
          "শেলফে থাকা রক্ত সঙ্গে সঙ্গে রোগীকে দিয়ে এক ধাপেই ২৪ ঘণ্টার রিপ্লেসমেন্ট ডোনার খোঁজ চালু করা যায়।",
        ],
      },
      {
        icon: "lock",
        title: ["Three verdict buttons only", "শুধু তিনটি ফলাফল বাটন"],
        body: [
          "Press Donated, Not today, or Can't accept. No reason box exists and no disease name is ever stored in the database.",
          "রক্ত দিয়েছেন, আজ নয়, বা নেওয়া যাবে না চাপুন। কোনো কারণ লেখার ঘর নেই, কোনো রোগের নামও সংরক্ষিত হয় না।",
        ],
      },
      {
        icon: "shield",
        title: ["Quick arrival code check", "সহজ আগমন কোড যাচাই"],
        body: [
          "Enter the donor's 4-digit arrival code at the counter to verify identity and unlock the rider's first-leg fare.",
          "কাউন্টারে ডোনারের ৪ সংখ্যার আগমন কোড মিলিয়ে নিন; এতে পরিচয় নিশ্চিত হয় এবং রাইডারের ১ম ধাপের ভাড়া খোলে।",
        ],
      },
    ],
    steps: [
      {
        title: ["Inspect the slip", "স্লিপ যাচাই করুন"],
        detail: ["Approve, reject, or issue matching shelf stock.", "অনুমোদন দিন, বাতিল করুন, বা শেলফ স্টক দিন।"],
      },
      {
        title: ["Confirm arrival code", "আগমন কোড মিলান"],
        detail: ["Check the donor's 4-digit code at your counter.", "কাউন্টারে ডোনারের ৪ সংখ্যার কোড যাচাই করুন।"],
      },
      {
        title: ["Tap one verdict", "একটি ফলাফল চাপুন"],
        detail: ["Donated, Not today, or Can't accept - done.", "রক্ত দিয়েছেন, আজ নয়, বা নেওয়া যাবে না - শেষ।"],
      },
    ],
  },
  {
    id: "ops",
    tab: ["Ops Agent", "অপস এজেন্ট"],
    badge: ["For ops desk", "অপস ডেস্কের জন্য"],
    metric: ["5 min", "৫ মিনিট"],
    metricNote: ["Overdue slip rescue alert window", "দেরি হওয়া স্লিপ উদ্ধারের সময়সীমা"],
    headline: [
      "Step in only when a human touch saves the mission.",
      "ঠিক তখনই হাত বাড়ান যখন মানুষের সহায়তায় মিশনটি বাঁচে।",
    ],
    summary: [
      "Watch overdue approvals, connect families and donors through a phone-free call relay, unlock locked pickup codes, and follow up on unwell donors.",
      "দেরি হওয়া অনুমোদন দেখুন, নম্বর গোপন রেখে কল রিলে করুন, লক হওয়া পিকআপ কোড খুলুন, আর অসুস্থ ডোনারের খোঁজ নিন।",
    ],
    ctaLabel: ["Open ops desk", "অপস ডেস্ক খুলুন"],
    ctaHref: "/ops",
    benefits: [
      {
        icon: "clock",
        title: ["Overdue request rescue", "দেরি হওয়া আবেদনের দ্রুত সাড়া"],
        body: [
          "Emergency slips waiting past 5 minutes surface right at the top so no critical patient sits forgotten in a queue.",
          "৫ মিনিটের বেশি অপেক্ষায় থাকা জরুরি স্লিপ সবার ওপরে উঠে আসে, তাই কোনো রোগী অপেক্ষায় আটকে থাকে না।",
        ],
      },
      {
        icon: "phone",
        title: ["Human masked call relay", "নম্বর গোপন রেখে কল রিলে"],
        body: [
          "Bridge a family and a donor when coordination gets tricky without ever exposing either person's phone number.",
          "দুজনের কারও ফোন নম্বর না দেখিয়েই পরিবার ও ডোনারের মধ্যে জরুরি যোগাযোগ করিয়ে দিন।",
        ],
      },
      {
        icon: "lock",
        title: ["Locked PIN recovery", "লক হওয়া কোড আনলক"],
        body: [
          "After 5 wrong pickup code tries, the account locks automatically. Only Ops can verify the real situation and unlock it.",
          "৫ বার ভুল পিকআপ কোডে অ্যাকাউন্ট নিজেই লক হয়। আসল অবস্থা যাচাই করে শুধু অপস টিম সেটি খুলতে পারে।",
        ],
      },
      {
        icon: "heart",
        title: ["Post-donation wellness care", "রক্তদানের পর খোঁজখবর"],
        body: [
          "When a donor replies 'Unwell' on the next-day check-in, a callback ticket opens immediately for your team.",
          "পরদিনের খোঁজে কোনো ডোনার 'শরীর খারাপ' জানালে সঙ্গে সঙ্গে আপনার ডেস্কে কলের তালিকা তৈরি হয়।",
        ],
      },
    ],
    steps: [
      {
        title: ["Spot the alert", "সতর্কবার্তা দেখুন"],
        detail: ["Overdue slips, locked codes, or unwell replies rise first.", "দেরি হওয়া স্লিপ, লক কোড বা অসুস্থ বার্তা আগে দেখায়।"],
      },
      {
        title: ["Resolve safely", "নিরাপদে সমাধান করুন"],
        detail: ["Relay calls, verify trips, or unlock pickup codes.", "কল রিলে, ট্রিপ যাচাই, বা পিকআপ কোড আনলক করুন।"],
      },
      {
        title: ["Close the loop", "কাজ শেষ করুন"],
        detail: ["Keep every donor safe and every patient moving.", "প্রতিটি ডোনারকে নিরাপদ ও প্রতিটি আবেদন চালু রাখুন।"],
      },
    ],
  },
  {
    id: "leader",
    tab: ["Circle Leader", "সার্কেল লিডার"],
    badge: ["For campus & clubs", "ক্যাম্পাস ও ক্লাবের জন্য"],
    metric: ["0 health data", "০ স্বাস্থ্য তথ্য"],
    metricNote: ["Community trust without privacy leaks", "গোপনীয়তা রক্ষা করেই কমিউনিটি সেবা"],
    headline: [
      "Rally your campus or club without seeing anyone's medical file.",
      "কারও ব্যক্তিগত স্বাস্থ্য তথ্য না দেখেই আপনার ক্যাম্পাস বা ক্লাব পরিচালনা করুন।",
    ],
    summary: [
      "Verified Circle Invite Codes route requests to your community first (Round 0), while you manage invites and charity ride funds cleanly.",
      "যাচাই করা সার্কেল ইনভাইট কোড থাকলে আবেদন আগে আপনার কমিউনিটিতে যায় (রাউন্ড ০), আর আপনি সহজেই ইনভাইট ও চ্যারিটি ফান্ড পরিচালনা করেন।",
    ],
    ctaLabel: ["Open leader console", "লিডার কনসোল খুলুন"],
    ctaHref: "/leader",
    benefits: [
      {
        icon: "eye",
        title: ["Zero medical visibility", "কোনো স্বাস্থ্য তথ্য দেখা যায় না"],
        body: [
          "You see verified activity and readiness counts only. Screening answers and hospital verdicts never appear in your console.",
          "আপনি শুধু যাচাইকৃত কার্যক্রম ও প্রস্তুত সংখ্যা দেখেন। কোনো স্বাস্থ্য প্রশ্ন বা হাসপাতালের সিদ্ধান্ত কখনো দেখা যায় না।",
        ],
      },
      {
        icon: "users",
        title: ["Verified Round 0 alerts", "যাচাইকৃত রাউন্ড ০ অ্যালার্ট"],
        body: [
          "Give real families your Circle Invite Code so your trusted donors get alerted first before widening to the rest of Dhaka.",
          "পরিবারকে আপনার সার্কেল ইনভাইট কোড দিন যাতে পুরো ঢাকার আগে আপনার কমিউনিটির ডোনাররা খবর পান।",
        ],
      },
      {
        icon: "wallet",
        title: ["Campus charity fund tracking", "ক্যাম্পাস চ্যারিটি ফান্ড হিসাব"],
        body: [
          "See how your club's charity balance sponsors safe rides for families who cannot afford transport fares.",
          "অসচ্ছল পরিবারের রাইড ভাড়া মেটাতে আপনার ক্লাবের চ্যারিটি ফান্ড কীভাবে কাজে লাগছে তা পরিষ্কার দেখুন।",
        ],
      },
      {
        icon: "shield",
        title: ["No spam from outsiders", "বাইরের ভুয়া অনুরোধ বন্ধ"],
        body: [
          "Without a valid invite code, requests cannot claim your circle. Your members only hear from verified missions.",
          "বৈধ ইনভাইট কোড ছাড়া কেউ আপনার সার্কেলের নাম ব্যবহার করতে পারে না। সদস্যরা শুধু আসল মিশনের খবরই পান।",
        ],
      },
    ],
    steps: [
      {
        title: ["Invite your members", "সদস্যদের আমন্ত্রণ দিন"],
        detail: ["Share join codes with trusted campus or club donors.", "বিশ্বস্ত ক্যাম্পাস বা ক্লাব ডোনারদের কোড দিন।"],
      },
      {
        title: ["Share request code", "আবেদনের কোড দিন"],
        detail: ["Verified families unlock Round 0 alerts to your circle.", "যাচাইকৃত পরিবার আপনার সার্কেলে রাউন্ড ০ অ্যালার্ট পায়।"],
      },
      {
        title: ["Support ride funds", "রাইড ফান্ডে পাশে থাকুন"],
        detail: ["Keep funds healthy so fare cost never stops a donor.", "ফান্ড সচল রাখুন যাতে ভাড়া কোনো ডোনারকে না আটকায়।"],
      },
    ],
  },
];

function BenefitIcon({ kind }: { kind: RoleData["benefits"][number]["icon"] }) {
  const props = {
    width: 20,
    height: 20,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (kind) {
    case "shield":
      return (
        <svg {...props}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case "clock":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case "lock":
      return (
        <svg {...props}>
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
      );
    case "route":
      return (
        <svg {...props}>
          <circle cx="6" cy="18" r="2.5" />
          <circle cx="18" cy="6" r="2.5" />
          <path d="M8.5 18H13a3 3 0 0 0 3-3V8.5" />
        </svg>
      );
    case "heart":
      return (
        <svg {...props}>
          <path d="M19.5 12.6 12 20l-7.5-7.4a5 5 0 1 1 7.5-6.6 5 5 0 1 1 7.5 6.6z" />
        </svg>
      );
    case "check":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <path d="m8.5 12.5 2.5 2.5 4.5-5" />
        </svg>
      );
    case "phone":
      return (
        <svg {...props}>
          <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.4 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7A2 2 0 0 1 22 16.9z" />
        </svg>
      );
    case "wallet":
      return (
        <svg {...props}>
          <rect x="3" y="6" width="18" height="13" rx="2" />
          <path d="M3 10h18" />
          <circle cx="16.5" cy="14.5" r="1" />
        </svg>
      );
    case "users":
      return (
        <svg {...props}>
          <circle cx="9" cy="8" r="3" />
          <path d="M3 19a6 6 0 0 1 12 0" />
          <circle cx="17" cy="9" r="2.2" />
          <path d="M16 14.2a4.5 4.5 0 0 1 5 4.3" />
        </svg>
      );
    case "eye":
      return (
        <svg {...props}>
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <path d="m4 4 16 16" />
        </svg>
      );
  }
}

function RoleEmblem({ role }: { role: RoleId }) {
  return (
    <svg
      className="br-roles-emblem"
      viewBox="0 0 220 96"
      fill="none"
      aria-hidden="true"
    >
      {role === "family" && (
        <>
          <rect x="8" y="14" width="112" height="68" rx="14" fill="rgba(255,255,255,0.08)" />
          <rect x="24" y="30" width="52" height="8" rx="4" fill="rgba(255,255,255,0.85)" />
          <rect x="24" y="46" width="76" height="7" rx="3.5" fill="rgba(255,255,255,0.28)" />
          <rect x="24" y="60" width="44" height="7" rx="3.5" fill="rgba(255,255,255,0.28)" />
          <path d="M128 48h26" stroke="rgba(255,255,255,0.35)" strokeWidth="2.5" strokeDasharray="4 4" strokeLinecap="round" />
          <circle cx="180" cy="48" r="26" fill="var(--crimson)" />
          <path d="M180 35v26M167 48h26" stroke="#ffffff" strokeWidth="5" strokeLinecap="round" />
        </>
      )}
      {role === "donor" && (
        <>
          <path d="M36 68c28-40 62-40 90 0" stroke="rgba(255,255,255,0.24)" strokeWidth="3" strokeDasharray="6 6" strokeLinecap="round" />
          <circle cx="36" cy="68" r="10" fill="rgba(255,255,255,0.9)" />
          <circle cx="126" cy="68" r="10" fill="#34d399" />
          <path d="M81 18c9 12 16 20 16 28a16 16 0 1 1-32 0c0-8 7-16 16-28z" fill="var(--crimson)" />
          <rect x="148" y="32" width="60" height="36" rx="12" fill="rgba(255,255,255,0.1)" />
          <path d="m168 50 7 7 15-15" stroke="#6ee7b7" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {role === "rider" && (
        <>
          <rect x="8" y="58" width="204" height="6" rx="3" fill="rgba(255,255,255,0.14)" />
          <circle cx="48" cy="44" r="20" fill="rgba(255,255,255,0.12)" />
          <text x="48" y="49" textAnchor="middle" fill="#ffffff" fontSize="13" fontWeight="700" fontFamily="monospace">L1</text>
          <path d="M74 44h68" stroke="#6ee7b7" strokeWidth="3" strokeLinecap="round" />
          <circle cx="108" cy="44" r="7" fill="var(--crimson)" />
          <circle cx="168" cy="44" r="20" fill="#13793b" />
          <text x="168" y="49" textAnchor="middle" fill="#ffffff" fontSize="13" fontWeight="700" fontFamily="monospace">L2</text>
        </>
      )}
      {role === "staff" && (
        <>
          <rect x="10" y="20" width="58" height="56" rx="14" fill="#13793b" />
          <path d="m28 48 8 8 15-16" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="81" y="20" width="58" height="56" rx="14" fill="rgba(255,255,255,0.14)" />
          <circle cx="110" cy="48" r="10" stroke="#fcd34d" strokeWidth="4" />
          <rect x="152" y="20" width="58" height="56" rx="14" fill="rgba(190,18,60,0.9)" />
          <path d="M172 39l18 18M190 39l-18 18" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" />
        </>
      )}
      {role === "ops" && (
        <>
          <circle cx="110" cy="48" r="38" stroke="rgba(255,255,255,0.12)" strokeWidth="2.5" />
          <circle cx="110" cy="48" r="24" stroke="rgba(255,255,255,0.22)" strokeWidth="2.5" />
          <circle cx="110" cy="48" r="10" fill="var(--crimson)" />
          <path d="M110 48l24-18" stroke="#6ee7b7" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="144" cy="30" r="6" fill="#fcd34d" />
          <circle cx="72" cy="60" r="5" fill="#6ee7b7" />
        </>
      )}
      {role === "leader" && (
        <>
          <circle cx="110" cy="48" r="14" fill="var(--crimson)" />
          <circle cx="52" cy="30" r="10" fill="rgba(255,255,255,0.85)" />
          <circle cx="168" cy="30" r="10" fill="rgba(255,255,255,0.85)" />
          <circle cx="52" cy="68" r="10" fill="rgba(255,255,255,0.45)" />
          <circle cx="168" cy="68" r="10" fill="rgba(255,255,255,0.45)" />
          <path d="M62 34l35 10M158 34l-35 10M62 64l35-10M158 64l-35-10" stroke="rgba(255,255,255,0.3)" strokeWidth="2.5" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

export function RoleBenefits() {
  const { tx } = useLang();
  const [activeId, setActiveId] = useState<RoleId>("family");
  const [visible, setVisible] = useState(false);
  const sectionRef = useRef<HTMLElement | null>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { threshold: 0.12 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const role = ROLES.find((r) => r.id === activeId) ?? ROLES[0];
  const activeIndex = ROLES.findIndex((r) => r.id === activeId);

  function handleTabKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next = e.key === "ArrowRight"
      ? (index + 1) % ROLES.length
      : (index - 1 + ROLES.length) % ROLES.length;
    setActiveId(ROLES[next].id);
    tabRefs.current[next]?.focus();
  }

  return (
    <section
      id="roles"
      ref={sectionRef}
      className={`br-roles-section${visible ? " is-visible" : ""}`}
      aria-labelledby="br-roles-heading"
    >
      <style>{`
        .br-roles-section {
          padding: 72px 0;
          background: #ffffff;
        }
        .br-roles-reveal {
          opacity: 1;
          transform: none;
        }
        .br-roles-head {
          max-width: 720px;
          margin-bottom: 28px;
        }
        .br-roles-eyebrow {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 6px 14px;
          border-radius: var(--radius-pill);
          background: var(--crimson-tint);
          color: var(--crimson);
          font-size: 0.8125rem;
          font-weight: 700;
          margin-bottom: 14px;
        }
        .br-roles-title {
          font-family: var(--font-sora), var(--font-bangla), system-ui, sans-serif;
          font-size: clamp(1.65rem, 3.2vw, 2.35rem);
          font-weight: 700;
          line-height: 1.12;
          letter-spacing: -0.025em;
          color: var(--ink);
        }
        html[lang="bn"] .br-roles-title {
          line-height: 1.32;
          letter-spacing: 0;
        }
        .br-roles-sub {
          margin-top: 12px;
          color: var(--muted);
          font-size: 1rem;
          line-height: 1.6;
          max-width: 58ch;
        }
        .br-roles-track-wrap {
          margin-bottom: 26px;
          overflow-x: auto;
          padding-bottom: 4px;
          -webkit-overflow-scrolling: touch;
        }
        .br-roles-track {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 5px;
          border-radius: var(--radius-pill);
          background: var(--stone);
          min-width: max-content;
        }
        .br-roles-tab {
          appearance: none;
          border: 0;
          background: transparent;
          color: var(--ink-2);
          font-family: var(--font-dm), var(--font-bangla), system-ui, sans-serif;
          font-size: 0.875rem;
          font-weight: 600;
          min-height: 42px;
          padding: 9px 18px;
          border-radius: var(--radius-pill);
          cursor: pointer;
          white-space: nowrap;
          transition: background-color 0.18s ease, color 0.18s ease, transform 0.16s ease;
        }
        .br-roles-tab:hover {
          background: #dfe4ee;
          color: var(--ink);
        }
        .br-roles-tab.is-active {
          background: var(--ink);
          color: #ffffff;
        }
        .br-roles-tab:focus-visible {
          outline: 2px solid var(--crimson);
          outline-offset: 2px;
        }
        .br-roles-bento {
          display: grid;
          grid-template-columns: minmax(0, 1.05fr) minmax(0, 1.35fr);
          gap: 16px;
          animation: brRolesSwap 0.34s var(--ease-out) both;
        }
        @keyframes brRolesSwap {
          from {
            opacity: 0;
            transform: translateY(10px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
        .br-roles-focal {
          background: var(--ink);
          color: #ffffff;
          border-radius: 22px;
          padding: 30px;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          gap: 24px;
        }
        .br-roles-focal-top {
          display: flex;
          flex-direction: column;
          gap: 16px;
        }
        .br-roles-focal-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
        }
        .br-roles-dark-pill {
          display: inline-flex;
          align-items: center;
          padding: 6px 13px;
          border-radius: var(--radius-pill);
          background: rgba(255, 255, 255, 0.12);
          color: #ffffff;
          font-size: 0.8125rem;
          font-weight: 600;
        }
        .br-roles-metric-box {
          padding: 18px 20px;
          border-radius: 16px;
          background: rgba(255, 255, 255, 0.07);
        }
        .br-roles-metric {
          font-family: var(--font-mono), var(--font-bangla), ui-monospace, monospace;
          font-size: clamp(1.85rem, 3vw, 2.45rem);
          font-weight: 700;
          line-height: 1.1;
          color: #ffffff;
          font-variant-numeric: tabular-nums;
        }
        .br-roles-metric-note {
          margin-top: 6px;
          font-size: 0.875rem;
          color: var(--dark-muted);
        }
        .br-roles-focal-title {
          font-family: var(--font-sora), var(--font-bangla), system-ui, sans-serif;
          font-size: clamp(1.3rem, 2.1vw, 1.65rem);
          font-weight: 700;
          line-height: 1.24;
          letter-spacing: -0.02em;
          color: #ffffff;
        }
        html[lang="bn"] .br-roles-focal-title {
          line-height: 1.38;
          letter-spacing: 0;
        }
        .br-roles-focal-copy {
          font-size: 0.9375rem;
          line-height: 1.6;
          color: var(--dark-muted);
        }
        .br-roles-emblem {
          width: 100%;
          max-width: 240px;
          height: auto;
          display: block;
        }
        .br-roles-focal-cta {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          min-height: 48px;
          padding: 12px 24px;
          border-radius: var(--radius-pill);
          background: #ffffff;
          color: var(--ink);
          font-size: 0.9375rem;
          font-weight: 700;
          text-decoration: none;
          align-self: flex-start;
          transition: background-color 0.16s ease, color 0.16s ease, transform 0.18s var(--ease-out);
        }
        .br-roles-focal-cta:hover {
          background: var(--crimson);
          color: #ffffff;
          transform: translateY(-1.5px);
        }
        .br-roles-focal-cta:focus-visible {
          outline: 2px solid #ffffff;
          outline-offset: 3px;
        }
        .br-roles-cards {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 14px;
        }
        .br-roles-card {
          background: var(--stone);
          border-radius: 20px;
          padding: 22px;
          display: flex;
          flex-direction: column;
          gap: 12px;
          transition: transform 0.2s var(--ease-out);
        }
        .br-roles-card:hover {
          transform: translateY(-2px);
        }
        .br-roles-card-head {
          display: flex;
          align-items: center;
          gap: 10px;
        }
        .br-roles-icon {
          width: 24px;
          height: 24px;
          color: var(--crimson);
          display: grid;
          place-items: center;
          flex: none;
        }
        .br-roles-card-title {
          font-family: var(--font-sora), var(--font-bangla), system-ui, sans-serif;
          font-size: 1.02rem;
          font-weight: 700;
          line-height: 1.3;
          color: var(--ink);
        }
        .br-roles-card-body {
          font-size: 0.9rem;
          line-height: 1.58;
          color: var(--muted);
        }
        .br-roles-timeline {
          grid-column: 1 / -1;
          background: var(--stone);
          border-radius: 20px;
          padding: 24px 26px;
        }
        .br-roles-timeline-label {
          font-size: 0.8125rem;
          font-weight: 700;
          color: var(--ink-2);
          margin-bottom: 16px;
        }
        .br-roles-steps {
          list-style: none;
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 18px;
        }
        .br-roles-step {
          display: flex;
          gap: 12px;
          align-items: flex-start;
        }
        .br-roles-step-num {
          width: 30px;
          height: 30px;
          border-radius: 999px;
          background: #ffffff;
          color: var(--ink);
          font-family: var(--font-mono), ui-monospace, monospace;
          font-size: 0.8125rem;
          font-weight: 700;
          display: grid;
          place-items: center;
          flex: none;
        }
        .br-roles-step-title {
          font-weight: 700;
          font-size: 0.9375rem;
          color: var(--ink);
          line-height: 1.3;
        }
        .br-roles-step-detail {
          margin-top: 3px;
          font-size: 0.84375rem;
          line-height: 1.5;
          color: var(--muted);
        }
        @media (max-width: 900px) {
          .br-roles-bento {
            grid-template-columns: 1fr;
          }
        }
        @media (max-width: 640px) {
          .br-roles-section {
            padding: 52px 0;
          }
          .br-roles-focal {
            padding: 22px;
          }
          .br-roles-cards {
            grid-template-columns: 1fr;
          }
          .br-roles-steps {
            grid-template-columns: 1fr;
            gap: 14px;
          }
          .br-roles-track-wrap {
            overflow-x: visible;
          }
          .br-roles-track {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            width: 100%;
            min-width: 0;
            border-radius: 20px;
            padding: 6px;
            gap: 6px;
          }
          .br-roles-tab {
            min-height: 44px;
            padding: 10px 10px;
            border-radius: 14px;
            white-space: normal;
            text-align: center;
            line-height: 1.3;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .br-roles-bento {
            animation: none;
          }
          .br-roles-card:hover,
          .br-roles-focal-cta:hover {
            transform: none;
          }
        }
      `}</style>

      <div className="container">
        <div className="br-roles-head">
          <span className="br-roles-eyebrow">
            {tx("Six roles · One calm flow", "ছয়টি ভূমিকা · একটি সহজ ধারা")}
          </span>
          <h2 id="br-roles-heading" className="br-roles-title">
            {tx(
              "Whatever part you play, here is what you get.",
              "আপনার ভূমিকা যাই হোক, এখানে আপনার জন্য যা আছে।",
            )}
          </h2>
          <p className="br-roles-sub">
            {tx(
              "Switch roles below to see the exact promises, protections, and everyday steps built for you.",
              "নিচে যেকোনো ভূমিকা বেছে নিয়ে দেখুন আপনার জন্য ঠিক কী সুবিধা, সুরক্ষা ও সহজ ধাপ রাখা হয়েছে।",
            )}
          </p>
        </div>

        <div className="br-roles-track-wrap">
          <div className="br-roles-track" role="tablist" aria-label={tx("Select a role", "ভূমিকা বেছে নিন")}>
            {ROLES.map((item, idx) => {
              const selected = item.id === activeId;
              return (
                <button
                  key={item.id}
                  ref={(node) => {
                    tabRefs.current[idx] = node;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`br-roles-panel-${item.id}`}
                  id={`br-roles-tab-${item.id}`}
                  tabIndex={selected ? 0 : -1}
                  className={`br-roles-tab${selected ? " is-active" : ""}`}
                  onClick={() => setActiveId(item.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                >
                  {tx(item.tab[0], item.tab[1])}
                </button>
              );
            })}
          </div>
        </div>

        <div
          key={role.id}
          id={`br-roles-panel-${role.id}`}
          role="tabpanel"
          aria-labelledby={`br-roles-tab-${role.id}`}
          data-role-index={activeIndex}
          className="br-roles-bento"
        >
          <div className="br-roles-focal">
            <div className="br-roles-focal-top">
              <div className="br-roles-focal-row">
                <span className="br-roles-dark-pill">{tx(role.badge[0], role.badge[1])}</span>
              </div>
              <div className="br-roles-metric-box">
                <div className="br-roles-metric">{tx(role.metric[0], role.metric[1])}</div>
                <div className="br-roles-metric-note">{tx(role.metricNote[0], role.metricNote[1])}</div>
              </div>
              <h3 className="br-roles-focal-title">{tx(role.headline[0], role.headline[1])}</h3>
              <p className="br-roles-focal-copy">{tx(role.summary[0], role.summary[1])}</p>
            </div>

            <div className="br-roles-focal-row" style={{ alignItems: "flex-end", gap: 20 }}>
              <Link href={role.ctaHref} className="br-roles-focal-cta">
                {tx(role.ctaLabel[0], role.ctaLabel[1])}
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12h14" />
                  <path d="m13 6 6 6-6 6" />
                </svg>
              </Link>
              <RoleEmblem role={role.id} />
            </div>
          </div>

          <div className="br-roles-cards">
            {role.benefits.map((b) => (
              <article key={b.title[0]} className="br-roles-card">
                <div className="br-roles-card-head">
                  <span className="br-roles-icon" aria-hidden="true">
                    <BenefitIcon kind={b.icon} />
                  </span>
                  <h3 className="br-roles-card-title">{tx(b.title[0], b.title[1])}</h3>
                </div>
                <p className="br-roles-card-body">{tx(b.body[0], b.body[1])}</p>
              </article>
            ))}
          </div>

          <div className="br-roles-timeline">
            <div className="br-roles-timeline-label">
              {tx("Your whole day on BloodRide in 3 steps", "BloodRide-এ আপনার পুরো প্রক্রিয়া ৩টি ধাপে")}
            </div>
            <ol className="br-roles-steps">
              {role.steps.map((step, i) => (
                <li key={step.title[0]} className="br-roles-step">
                  <span className="br-roles-step-num" aria-hidden="true">0{i + 1}</span>
                  <div>
                    <div className="br-roles-step-title">{tx(step.title[0], step.title[1])}</div>
                    <div className="br-roles-step-detail">{tx(step.detail[0], step.detail[1])}</div>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}

export default RoleBenefits;
