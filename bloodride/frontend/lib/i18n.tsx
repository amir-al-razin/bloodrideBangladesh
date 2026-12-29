"use client";

// One language for the whole product. English is the server and first-paint default so the
// site renders exactly as documented in web_check.sh; Bangla is restored from localStorage
// after mount and never causes a hydration mismatch.
import {
  Suspense,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import { usePathname } from "next/navigation";
import { ApiError, MONTHS_BN, componentLabel, formatApiError, requestModeLabel } from "@/lib/api";

export type Lang = "en" | "bn";

export type Bilingual = { en: string; bn: string };

const STORAGE_KEY = "bloodride_lang";

type LanguageContextValue = {
  lang: Lang;
  setLang: (next: Lang) => void;
  toggleLang: () => void;
  tx: (en: string, bn: string) => string;
  pick: (value: Bilingual) => string;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);

// localStorage is the single source of truth. useSyncExternalStore hands the server (and the
// hydration pass) English, then switches to the saved choice on the next render: no mismatch,
// no setState inside an effect.
const listeners = new Set<() => void>();

function readLang(): Lang {
  try {
    const current = window.localStorage.getItem(STORAGE_KEY);
    if (current === "bn" || current === "en") return current;
    const legacy = window.localStorage.getItem("br_lang");
    if (legacy === "bn" || legacy === "en") {
      window.localStorage.setItem(STORAGE_KEY, legacy);
      window.localStorage.removeItem("br_lang");
      return legacy;
    }
    return "en";
  } catch {
    return "en";
  }
}

function subscribeLang(callback: () => void) {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function writeLang(next: Lang) {
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // private mode: the choice still holds for this page view
  }
  document.documentElement.lang = next;
  for (const listener of listeners) listener();
}

function DocumentTitleSync({ lang }: { lang: Lang }) {
  const pathname = usePathname();
  useEffect(() => {
    document.title = documentTitle(pathname ?? "/", lang);
  }, [lang, pathname]);
  return null;
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const lang = useSyncExternalStore(subscribeLang, readLang, () => "en" as Lang);

  // Keep the document in step with the visible language for screen readers and :lang() fonts.
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    writeLang(next);
  }, []);

  const toggleLang = useCallback(() => {
    writeLang(lang === "en" ? "bn" : "en");
  }, [lang]);

  const value = useMemo<LanguageContextValue>(
    () => ({
      lang,
      setLang,
      toggleLang,
      tx: (en: string, bn: string) => (lang === "bn" ? bn : en),
      pick: (item: Bilingual) => (lang === "bn" ? item.bn : item.en),
    }),
    [lang, setLang, toggleLang],
  );

  return (
    <LanguageContext.Provider value={value}>
      <Suspense fallback={null}>
        <DocumentTitleSync lang={lang} />
      </Suspense>
      {children}
    </LanguageContext.Provider>
  );
}

// The tab is part of the interface. Every route has a name in both languages so a Bangla reader
// never sees an English title, and a route that forgets to declare metadata still gets one.
const TITLES: { prefix: string; en: string; bn: string }[] = [
  { prefix: "/alert", en: "Your blood request - BloodRide BD", bn: "আপনার রক্তের অনুরোধ - BloodRide BD" },
  { prefix: "/track", en: "Track your request - BloodRide BD", bn: "আপনার আবেদন ট্র্যাক করুন - BloodRide BD" },
  { prefix: "/certificate", en: "Donation certificate - BloodRide BD", bn: "রক্তদানের সনদ - BloodRide BD" },
  { prefix: "/request", en: "Request blood - BloodRide BD", bn: "রক্তের আবেদন - BloodRide BD" },
  { prefix: "/donor", en: "Donors - BloodRide BD", bn: "রক্তদাতা - BloodRide BD" },
  { prefix: "/staff", en: "Hospital staff - BloodRide BD", bn: "হাসপাতাল স্টাফ - BloodRide BD" },
  { prefix: "/ops", en: "Ops desk - BloodRide BD", bn: "অপস ডেস্ক - BloodRide BD" },
  { prefix: "/rider", en: "Rider - BloodRide BD", bn: "রাইডার - BloodRide BD" },
  { prefix: "/leader", en: "Circle leader - BloodRide BD", bn: "সার্কেল লিডার - BloodRide BD" },
  { prefix: "/admin", en: "Admin - BloodRide BD", bn: "অ্যাডমিন - BloodRide BD" },
  { prefix: "/posters", en: "Hospital QR posters - BloodRide BD", bn: "হাসপাতালের QR পোস্টার - BloodRide BD" },
  { prefix: "/poster", en: "Hospital QR poster - BloodRide BD", bn: "হাসপাতালের QR পোস্টার - BloodRide BD" },
  { prefix: "/flow", en: "System flow - BloodRide BD", bn: "সিস্টেম ফ্লো - BloodRide BD" },
  { prefix: "/faq", en: "FAQ - BloodRide BD", bn: "সচরাচর প্রশ্ন - BloodRide BD" },
];

const HOME_TITLE = {
  en: "BloodRide BD - Find a blood donor near the hospital",
  bn: "BloodRide BD - হাসপাতালের কাছে রক্তদাতা খুঁজুন",
};

function documentTitle(pathname: string, lang: Lang): string {
  const hit = TITLES.find((t) => pathname === t.prefix || pathname.startsWith(`${t.prefix}/`));
  if (!hit) return lang === "bn" ? HOME_TITLE.bn : HOME_TITLE.en;
  return lang === "bn" ? hit.bn : hit.en;
}

/** Read the current language. Safe outside the provider: English, read-only. */
export function useLang(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (ctx) return ctx;
  return {
    lang: "en",
    setLang: () => {},
    toggleLang: () => {},
    tx: (en: string) => en,
    pick: (item: Bilingual) => item.en,
  };
}

// ---------- domain labels -------------------------------------------------------------

const BN_COMPONENTS: Record<string, string> = {
  whole_blood: "হোল ব্লাড (পূর্ণ রক্ত)",
  rcc: "প্যাকড রেড সেল (PRBC)",
  plt_apheresis: "প্লেটলেট অ্যাফেরেসিস",
  plt_conc: "প্লেটলেট কনসেন্ট্রেট",
  ffp: "ফ্রেশ ফ্রোজেন প্লাজমা (FFP)",
  cryo: "ক্রায়োপ্রেসিপিটেট",
  prp: "প্লেটলেট রিচ প্লাজমা (PRP)",
};

export function componentLabelLang(value: string | null | undefined, lang: Lang): string {
  if (lang !== "bn") return componentLabel(value);
  if (!value) return BN_COMPONENTS.whole_blood;
  return BN_COMPONENTS[value] ?? value.replace(/_/g, " ");
}

export function requestModeLabelLang(value: string | null | undefined, lang: Lang): string {
  if (lang !== "bn") return requestModeLabel(value);
  const stock = value === "stock_swap" || value === "replacement" || value === "exchange";
  if (!value || value === "voluntary") return "স্বেচ্ছাসেবী ডোনার ও রাইড";
  if (stock) return "ব্লাড ব্যাংক স্টক + রিপ্লেসমেন্ট";
  return value.replace(/_/g, " ");
}

// Every refusal the API can hand a person in the browser, already spoken in Bangla.
const BN_ERRORS: Record<string, string> = {
  BR001: "নিয়ম অনুযায়ী এখনো নয়: আপনার বিশ্রামের সময় চলছে, অথবা আপনি অ্যালার্ট বন্ধ রেখেছেন।",
  BR002: "ব্লাড ব্যাংকের একজন অনুমোদন না দেওয়া পর্যন্ত কোনো অ্যালার্ট যায় না।",
  BR003: "অনুরোধ বা তথ্যটি খুঁজে পাওয়া যায়নি। লিংকটি আবার দেখুন।",
  BR004: "এই অ্যালার্টটি আপনাকে দেওয়া হয়নি, অথবা সময় শেষ হয়ে গেছে।",
  BR005: "এই ট্রিপটি ইতিমধ্যে পরের ধাপে গেছে। রিফ্রেশ করে দেখুন।",
  BR006: "এই অনুরোধটি বন্ধ হয়ে গেছে।",
  BR007: "আপনি এই অনুরোধে আগেই উত্তর দিয়েছেন।",
  BR008: "শুধু এই হাসপাতালের স্টাফ এটি করতে পারেন।",
  BR012: "এই স্লিপটির সিদ্ধান্ত আগেই নেওয়া হয়েছে। ফল দেখতে রিফ্রেশ করুন।",
  BR013: "ফোন নম্বর অথবা পাসওয়ার্ড মেলেনি। দুটোই দেখে আবার চেষ্টা করুন।",
  BR014: "এই ফোন নম্বরে আগেই একটি অ্যাকাউন্ট আছে।",
  BR015: "এই ফোন নম্বরটি বন্ধ করা আছে। হাসপাতালের সঙ্গে যোগাযোগ করুন।",
  BR016: "এই দাতার রেকর্ড খুঁজে পাওয়া যায়নি।",
  BR017: "এই অনুরোধের সার্কেলটি এখনো যাচাই হয়নি, তাই অ্যালার্ট পাঠানো যাবে না।",
  BR018: "এই ইনভাইট কোডটি সঠিক নয় বা মেয়াদ শেষ।",
  BR020: "আজ আপনি রক্ত দিতে পারবেন না। স্বাস্থ্য প্রশ্নের উত্তর দিন, অথবা বিশ্রামের তারিখ পর্যন্ত অপেক্ষা করুন।",
  BR021: "এই মিশন বা ট্রিপটি খুঁজে পাওয়া যায়নি।",
  BR022: "এই ট্রিপটি এরই মধ্যে আরেকজন রাইডার নিয়ে নিয়েছেন।",
  BR023: "রাইডার হিসাবে আপনি বর্তমানে ডিউটিতে নেই।",
  BR024: "আপনার একটি ট্রিপ চলছে। সেটি শেষ করে তারপর নতুন ট্রিপ নিন।",
  BR025: "আপনি এই অনুরোধের অংশ নন।",
  BR030: "রক্তদানের পর ২০ মিনিটের বিশ্রাম শেষ হয়নি। বিশ্রাম শেষ হলে ড্রপ-অফ নিশ্চিত করুন।",
  BR031: "এই অবস্থায় বা এই কারণে কাজটি করা যাবে না। আগের ধাপ বা তথ্য দেখে নিন।",
  BR032: "কোডটি মেলেনি। ডোনারের ফোনে থাকা কোডটি আবার দেখে নিন।",
  BR033: "ট্রিপ শুরুর আগে নিরাপত্তা চেকলিস্টের সব ঘর মিলিয়ে নিন।",
  BR034: "এটি আপনার মিশন, রক্তদান বা অনুমোদিত কাজের আওতায় নয়।",
  BR035: "এই অ্যাকাউন্ট থেকে এই অপারেশন বা হাসপাতালের কাজটি করা যাবে না।",
  BR036: "ওই কলটি আগেই বন্ধ হয়েছে।",
  BR037: "আপনি এই অনুরোধের অংশ নন, তাই কল রিলের অনুরোধ করা যাবে না।",
  BR038: "আপনি কোনো ট্রিপে নেই, তাই কিছু ট্র্যাক হচ্ছে না।",
  BR039: "কোড ৫ বার ভুল হয়েছে। অ্যাকাউন্ট সাময়িকভাবে লক করা হয়েছে, অপারেশন টিমকে জানান।",
  BR040: "লেজার এন্ট্রিগুলো পরিবর্তন বা মুছে ফেলা যায় না।",
  BR041: "চ্যারিটি ফান্ডে যথেষ্ট ব্যালান্স নেই।",
  BR042: "এই মিশনের ভাড়া আগেই কেউ বহন করেছেন।",
  BR043: "মানটি সঠিক সীমার মধ্যে দিন (১ থেকে ৩৬৫ দিন বা ধনাত্মক অঙ্ক)।",
  BR044: "এই রাইডের ভাড়া আগেই পরিশোধ হয়েছে।",
  BR045: "মাস্কড চ্যাটে ফোন নম্বর পাঠানো যাবে না। আবেদনপত্রের লিংক দিয়েই কথা বলুন।",
  BR046: "পিকআপের ৩০০ মিটার বা ড্রপ-অফের ৩৫০ মিটারের মধ্যে গিয়ে কোড যাচাই করুন।",
  BR047: "এই অনুরোধের জন্য পর্যাপ্ত ব্লাড ব্যাংক স্টক নেই।",
  BR048: "সাইন ইন করার আগে একটি ওটিপি কোড দিয়ে এই ফোন নম্বরটি যাচাই করুন।",
  BR050: "বর্তমান পাসওয়ার্ডটি সঠিক নয়।",
  BR051: "কমপক্ষে ৮ অক্ষরের পাসওয়ার্ড দিন যা কোনো ডেমো পাসওয়ার্ড নয়।",
  BR052: "পেমেন্টের অবস্থার এই পরিবর্তনটি অনুমোদিত নয়।",
  BR053: "এই আবেদনে ভাড়া সহায়তার অনুরোধ করা হয়নি।",
  code_locked: "কোড ৫ বার ভুল হয়েছে। অ্যাকাউন্ট সাময়িকভাবে লক করা হয়েছে, অপারেশন টিমকে জানান।",
  phone_in_message: "মাস্কড চ্যাটে ফোন নম্বর পাঠানো যাবে না। আবেদনপত্রের লিংক দিয়েই কথা বলুন।",
  insufficient_stock: "এই অনুরোধের জন্য পর্যাপ্ত স্টক ইউনিট নেই।",
  not_signed_in: "আপনি সাইন ইন করা নেই। আবার সাইন ইন করুন।",
  network: "সার্ভারে পৌঁছানো যাচ্ছে না। ইন্টারনেট দেখে আবার চেষ্টা করুন।",
  unreachable: "এখন BloodRide-এ পৌঁছানো যাচ্ছে না। ইন্টারনেট দেখে আবার চেষ্টা করুন।",
  invalid_input: "কিছু তথ্য ঠিক নেই। ঘরগুলো আবার দেখুন।",
  // who is asking: the guard in front of every role page
  signed_out: "অনুগ্রহ করে সাইন ইন করুন।",
  not_donor: "এই অ্যাকাউন্টটি রক্তদাতার অ্যাকাউন্ট নয়।",
  not_staff: "শুধু হাসপাতালের স্টাফ এই পেজ খুলতে পারেন।",
  not_admin: "শুধু BloodRide টিম এই পেজ খুলতে পারেন।",
  not_rider: "এটি রাইডারের পেজ।",
  not_leader: "এই পেজটি সার্কেল লিডারদের জন্য।",
  not_ops: "শুধু অপস ডেস্ক ভাউচার অনুমোদন করতে পারে।",
  not_allowed: "এটি আপনার হাসপাতাল নয়।",
  no_circle: "এই অ্যাকাউন্টের কোনো সার্কেল নেই। সার্কেল লিডার অ্যাকাউন্ট দিয়ে সাইন ইন করুন।",
  no_such_user: "এই অ্যাকাউন্টটি নেই।",
  no_account: "এই নম্বরে এখনো কোনো BloodRide অ্যাকাউন্ট নেই।",
  not_found: "এমন কোনো কিছু পাওয়া যায়নি। লিংকটি আবার দেখুন।",
  closed: "এই অনুরোধটি বন্ধ হয়ে গেছে।",
  request_closed: "এই অনুরোধটি স্টক থেকে পূরণ করা যাবে না।",
  alert_not_found: "এই অ্যালার্টটি আপনাকে দেওয়া হয়নি, অথবা সময় শেষ হয়ে গেছে।",
  fare_help_not_requested: "এই আবেদনে ভাড়া সহায়তার অনুরোধ করা হয়নি।",
  token_owned: "এই ডিভাইসের নোটিফিকেশন টোকেনটি ইতিমধ্যেই অন্য একটি অ্যাকাউন্টে নিবন্ধিত আছে। আগে সেখান থেকে সাইন আউট করুন।",
  no_donor_yet: "এই অনুরোধটি এখনো কেউ নেননি।",
  no_mission: "এই অনুরোধের সঙ্গে কোনো সক্রিয় ডোনার মিশন নেই।",
  no_active_trip: "এখন কোনো রাইডারের ট্রিপ চালু নেই।",
  no_active_donation: "রক্তদানের পরের বিশ্রামের সময়ে এখন কেউ নেই।",
  no_charity_fund: "এখন কোনো ক্যাম্পাস চ্যারিটি ফান্ডে ব্যালান্স নেই।",
  no_rider_yet: "এই অনুরোধটি এখনো কেউ নেননি।",
  already_responded: "আপনি এই অনুরোধে আগেই উত্তর দিয়েছেন।",
  code_mismatch: "কোডটি ডোনারের ফোনে থাকা কোডের সঙ্গে মিলছে না।",
  rest_not_over: "ডোনার এখনো বিশ্রামে আছেন।",
  wrong_stage: "ট্রিপটি এখনো পিকআপের জন্য তৈরি নয়।",
  rider_too_far: "পিকআপ নিশ্চিত করার আগে পিকআপ পয়েন্টের ৩০০ মিটারের মধ্যে যান।",
  checklist_missing: "আগে অতিরিক্ত হেলমেট ও ফোন চার্জের ঘর টিক দিন।",
  cannot_cancel: "এই ট্রিপটি এখান থেকে আর বাতিল করা যাবে না।",
  not_on_request: "আপনি এই অনুরোধের অংশ নন।",
  not_on_a_trip: "আপনি কোনো ট্রিপে নেই, তাই কিছু ট্র্যাক হচ্ছে না।",
  not_in_circle: "ওই ব্যক্তি আপনার সার্কেলে নেই।",
  // the counter, the money, and the slip
  already_paid: "এই রাইডের ভাড়া আগেই পরিশোধ হয়েছে।",
  already_recorded: "ওই দিনের একটি রক্তদান আগেই নথিভুক্ত আছে।",
  already_sponsored: "এই মিশনের ভাড়া আগেই কেউ বহন করেছেন।",
  insufficient_funds: "ওই ফান্ডে যথেষ্ট ব্যালান্স নেই।",
  bad_amount: "পুরো টাকার অঙ্ক লিখুন।",
  bad_fund: "একটি চ্যারিটি ফান্ড বেছে নিন।",
  bad_method: "বিকাশ, কার্ড, নগদ অথবা ক্যাম্পাস চ্যারিটি ফান্ড বেছে নিন।",
  bad_report: "একটি কারণ বেছে নিন।",
  bad_slip: "ডাক্তারের স্লিপের ছবি আপলোড করুন।",
  slip_reused: "এই স্লিপের ছবিটি আগেই অন্য অনুরোধে ব্যবহার হয়েছে।",
  slip_too_large: "স্লিপের ছবিটি ৫ এমবির কম হতে হবে।",
  invite_bad: "এই ইনভাইট কোডটি এই সার্কেলের জন্য নয়।",
  too_many_donors: "একটি কোহর্টে সর্বোচ্চ ৪ জন ডোনার রাখা যায়।",
  relay_closed: "ওই কলটি আগেই বন্ধ হয়েছে।",
  otp_cooldown: "আরেকটি কোড চাওয়ার আগে কিছুক্ষণ অপেক্ষা করুন।",
  otp_invalid: "কোডটি ভুল অথবা মেয়াদ শেষ। নতুন কোড নিন।",
  otp_locked: "অনেকবার ভুল কোড। নতুন কোড নিয়ে আবার চেষ্টা করুন।",
  phone_taken: "এই নম্বরে আগেই একটি অ্যাকাউন্ট আছে।",
  weak_password: "কমপক্ষে ৮ অক্ষরের পাসওয়ার্ড দিন।",
  too_many_streams: "লাইভ আপডেট এখন সীমায় পৌঁছেছে, কিছুক্ষণ পর আবার চেষ্টা করুন।",
  sms_failed: "এসএমএস পাঠানো গেল না। একটু পরে আবার চেষ্টা করুন।",
  sms_not_configured: "এই সার্ভারে এসএমএস পাঠানোর সেবা চালু নেই। অপারেশন টিমকে জানান।",
  push_failed: "নোটিফিকেশন পাঠানো গেল না। আবার চেষ্টা করুন।",
  // what the person typed
  bad_phone: "১১ সংখ্যার মোবাইল নম্বর দিন, যেমন 01712345678।",
  bad_name: "রোগীর নাম লিখুন।",
  bad_blood_group: "সঠিক রক্তের গ্রুপ বেছে নিন।",
  bad_component: "সঠিক উপাদান বেছে নিন।",
  bad_request_mode: "সঠিক আবেদনের ধরন বেছে নিন।",
  bad_urgency: "কতটা জরুরি তা বেছে নিন।",
  bad_time: "রক্ত কখন প্রয়োজন তা লিখুন।",
  bad_date: "রক্তদানের তারিখ ভবিষ্যতের হতে পারবে না।",
  bad_feeling: "কেমন লাগছে জানান: ভালো অথবা শরীর খারাপ।",
  bad_sex: "লিঙ্গ পুরুষ অথবা নারী হবে।",
  bad_km: "১ থেকে ৬০ কিমির মধ্যে দূরত্ব বেছে নিন।",
  bad_cap: "সপ্তাহে ১ থেকে ৫০টি অ্যালার্ট।",
  bad_location: "এই লোকেশনটি বাংলাদেশের বাইরে।",
  bad_position: "এই অবস্থানটি বাংলাদেশের বাইরে।",
  bad_message: "১ থেকে ৫০০ অক্ষরের মধ্যে লিখুন।",
  bad_input: "সংখ্যাগুলো পূর্ণ সংখ্যা হতে হবে।",
  bad_hours: "ঘণ্টার সংখ্যা পূর্ণ হতে হবে।",
  bad_units: "ইউনিটের সংখ্যা পূর্ণ হতে হবে।",
  bad_wait_days: "অপেক্ষার দিনগুলো পূর্ণ সংখ্যা হতে হবে।",
  bad_interval: "বিরতি ২১ থেকে ৩০ দিনের মধ্যে হতে হবে।",
  bad_kind: "ধরন সদস্য অথবা পারিবারিক হতে হবে।",
  incomplete: "ভূমিকা, নাম আর নম্বর, তিনটিই দরকার।",
  hospital_not_found: "এই হাসপাতালটি নেই।",
  donor_not_found: "এই ডোনার নেই।",
  circle_not_found: "এই সার্কেলটি নেই।",
  missing_token: "কোন ডিভাইস টোকেন সরাতে হবে তা লিখুন।",
  missing_ref: "লেনদেনের রেফারেন্স দরকার।",
  db_unavailable: "ডাটাবেজে পৌঁছানো যাচ্ছে না। কিছুক্ষণ পর আবার চেষ্টা করুন।",
  rate_limited: "একবারে অনেকবার চেষ্টা হয়েছে। এক মিনিট পর আবার চেষ্টা করুন।",
};

/** `formatApiError` in the reader's language. Unknown codes keep the API's own words. */
export function errorText(err: unknown, lang: Lang): string {
  const english = formatApiError(err);
  if (lang !== "bn") return english;
  if (err instanceof TypeError) return BN_ERRORS.unreachable;
  if (err instanceof ApiError) return BN_ERRORS[err.code] ?? english;
  return english;
}

// ---------- domain labels a screen prints verbatim --------------------------------------

/**
 * An enum the database hands the page must never reach the reader as a raw English word.
 * Each helper returns the Bangla word in Bangla, and the readable English value otherwise, so a
 * value nobody has thought about yet still shows something a person can act on.
 */
const BN_LABELS: Record<string, Record<string, string>> = {
  // The same three words the request form and the Android app use: "জরুরি", "আজই দরকার",
  // "নির্ধারিত". Not "অতি জরুরি" for urgent: that read as more severe than emergency, while the
  // database treats emergency as the tightest tier (5 minute approval).
  urgency: { emergency: "জরুরি", urgent: "আজই দরকার", scheduled: "নির্ধারিত" },
  mission: {
    reserved: "সংরক্ষিত",
    en_route: "পথে",
    at_hospital: "কাউন্টারে",
    resting: "বিশ্রামে",
    returning: "বাসার পথে",
    completed: "সম্পন্ন",
    cancelled: "বাতিল",
    failed_screening: "যাচাইয়ে বাদ",
  },
  rider_type: { volunteer: "স্বেচ্ছাসেবী", assigned: "নিযুক্ত" },
  verifier_role: { hospital_staff: "হাসপাতালের স্টাফ", ops_duty: "অপস ডিউটি" },
  community_kind: { area: "এলাকা", club: "ক্লাব", institution: "প্রতিষ্ঠান" },
  join_policy: { open: "খোলা", invite: "আমন্ত্রণ", email: "ইমেইল ডোমেইন" },
  travel_mode: { self: "নিজে যাচ্ছেন", escorted: "রাইডারসহ" },
};

// English needs words too where the stored value reads like a code on a staff screen.
const EN_LABELS: Record<string, Record<string, string>> = {
  urgency: { emergency: "Emergency", urgent: "Urgent, today", scheduled: "Scheduled" },
  mission: {
    reserved: "Reserved",
    en_route: "On the way",
    at_hospital: "At the counter",
    resting: "Resting",
    returning: "Going home",
    completed: "Completed",
    cancelled: "Cancelled",
    failed_screening: "Did not pass screening",
  },
};

export function enumLabel(group: keyof typeof BN_LABELS, value: string | null | undefined, lang: Lang): string {
  const raw = (value ?? "").trim();
  if (!raw) return "";
  if (lang === "bn") return BN_LABELS[group]?.[raw] ?? raw.replace(/_/g, " ");
  return EN_LABELS[group]?.[raw] ?? raw.replace(/_/g, " ");
}

// The screening questions live in the health_question table so a blood bank's own form can be
// matched without a code change, which means the row arrives in English. These are the questions a
// donor answers about their own body, so they are the last words in this product allowed to appear
// in a language the donor did not choose. A question someone adds later falls back to its own text.
const BN_HEALTH_QUESTIONS: Record<string, string> = {
  // The age and the weight clauses are separate questions now (the two weight thresholds used to
  // disagree on the same page), so each key says only what it asks.
  too_young_or_light: "আপনার বয়স কি ১৮ বছরের কম বা ৬০ বছরের বেশি?",
  fever_2w: "গত ২ সপ্তাহে জ্বর, ঠান্ডা অথবা অ্যান্টিবায়োটিক?",
  underweight_50kg: "আপনার ওজন কি এখন ৫০ কেজির কম?",
  tattoo_6m: "গত ৬ মাসে ট্যাটু, পিয়ার্সিং, অপারেশন অথবা রক্ত নেওয়া?",
  low_hb_anemia_history: "কম হিমোগ্লোবিন বা রক্তশূন্যতার কারণে সম্প্রতি রক্তদান থেকে বিরত রাখা হয়েছিল?",
  ever_hiv: "কখনো বলা হয়েছে যে আপনার এইচআইভি, হেপাটাইটিস বি বা সি, রক্তের রোগ, হৃদরোগ বা ক্যান্সার আছে?",
  injected_drugs: "কখনো ইনজেকশনে মাদক নিয়েছেন?",
};

export function healthQuestion(qKey: string, question: string, lang: Lang): string {
  if (lang !== "bn") return question;
  return BN_HEALTH_QUESTIONS[qKey] ?? question;
}

const BN_MONTHS_LONG = ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"];

/** "17 Dec, 07:38" stays exactly that in English; in Bangla the month speaks Bangla. */
export function monthName(date: Date, lang: Lang, long = false): string {
  if (lang !== "bn") {
    return date.toLocaleDateString("en-GB", long ? { month: "long" } : { month: "short" }).replace(/\.$/, "");
  }
  return (long ? BN_MONTHS_LONG : MONTHS_BN)[date.getMonth()] ?? MONTHS_BN[date.getMonth()];
}

/**
 * Arabic numerals are the Dhaka clinical norm for counters; Bangla numerals are used only in
 * prose headings, so a keypad, an SMS autofill or a hospital label never becomes ambiguous.
 */
export function banglaNumber(n: number): string {
  return String(n).replace(/[0-9]/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);
}
