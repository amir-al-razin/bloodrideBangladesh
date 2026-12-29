export type Lang = "en" | "bn";

export type Profile = {
  donor_id: number;
  full_name: string;
  phone: string;
  blood_group: string;
  community_id: number | null;
  community: string | null;
  community_kind: string | null;
  sex: "male" | "female" | null;
  pickup_landmark: string | null;
  health_verdict: "can_donate" | "wait" | "cannot" | null;
  can_donate_from: string | null;
  quiet_hours: string | null;
  max_km: string;
  alerts_per_week: number;
  invites_joined: number;
  is_available: boolean;
  next_eligible_date: string | null;
  current_location_at: string | null;
  last_donated: string | null;
  donations: number;
  web_push: boolean;
  telegram: boolean;
};

export type Alert = {
  request_id: number;
  distance_km: string;
  response: string;
  sent_at: string;
  seen_at: string | null;
  blood_group: string;
  urgency: string;
  needed_by: string;
  request_status: string;
  hospital: string;
};

export type History = {
  donations: { donation_id: number; donated_on: string; source: string; hospital: string | null; blood_group?: string | null }[];
  missions: { mission_id: number; status: string; created_at: string; hospital: string; blood_group: string }[];
};

export type CertificateRow = {
  donation_id: number;
  donated_on: string;
  hospital: string;
  hospital_address: string | null;
  mission_id: number | null;
  check_in_feeling: "fine" | "unwell" | null;
  checked_in_at: string | null;
};

export type Community = {
  community_id: number;
  name: string;
  kind: string;
  join_policy: string;
  email_domain: string | null;
};

// [English, Bangla, tone]
export const ANSWER: Record<string, [string, string, string]> = {
  pending: ["Waiting for you", "আপনার উত্তরের অপেক্ষায়", "crimson"],
  accepted: ["You said yes", "আপনি রাজি হয়েছেন", "emerald"],
  declined: ["You said no", "আপনি রাজি হননি", ""],
  backup: ["Backup", "ব্যাকআপ", "ochre"],
};

// [English, Bangla, tone]
export const MISSION_LABEL: Record<string, [string, string, string]> = {
  reserved: ["Reserved", "সংরক্ষিত", "cobalt"],
  en_route: ["Rider en route", "রাইডার আসছেন", "cobalt"],
  at_hospital: ["At hospital", "হাসপাতালে", "ochre"],
  donated: ["Donated", "রক্তদান সম্পন্ন", "emerald"],
  resting: ["Resting (20 min)", "বিশ্রাম (২০ মিনিট)", "emerald"],
  returning: ["Heading home", "বাসার পথে", "cobalt"],
  completed: ["Completed", "সম্পন্ন", "emerald"],
  cancelled: ["Cancelled", "বাতিল", ""],
  failed_screening: ["Not today", "আজ নয়", ""],
};

/** Pick the English or Bangla half of a bilingual label pair. */
export function pick(pair: [string, string, string] | undefined, lang: Lang): [string, string] {
  if (!pair) return ["", ""];
  return [lang === "bn" ? pair[1] : pair[0], pair[2]];
}

export const COPY: Record<Lang, Record<string, string>> = {
  en: {
    canDonate: "You can donate today",
    availableTitle: "Available for alerts",
    availableOn: "You will be alerted for nearby requests matching your limits.",
    availableOff: "Paused for new alerts. Active and answered missions remain visible below.",
    requests: "Requests & missions",
    history: "History",
    health: "Health check",
    settings: "Settings & circle",
    cooldown: "Cooldown",
    limitsTitle: "Your alert limits",
    limitsLead: "Your limits, not ours. We cannot alert you more often, further away, or during quiet hours.",
    quietHours: "Quiet hours",
    quietHint: "No alerts in this window, except a true emergency. Leave empty for none.",
    maxKm: "Max travel distance",
    perWeek: "Alerts per week",
    language: "Language",
    signOut: "Sign out",
    activeMissions: "Active and answered missions",
  },
  bn: {
    canDonate: "আপনি আজ রক্ত দিতে পারবেন",
    availableTitle: "অ্যালার্টের জন্য প্রস্তুত",
    availableOn: "আপনার সীমা অনুযায়ী আশেপাশের অনুরোধ এলে জানানো হবে।",
    availableOff: "নতুন অ্যালার্ট বন্ধ আছে। চলমান ও উত্তর দেওয়া মিশন নিচে দেখতে পাবেন।",
    requests: "অনুরোধ ও মিশন",
    history: "ইতিহাস",
    health: "স্বাস্থ্য যাচাই",
    settings: "সেটিংস ও সার্কেল",
    cooldown: "কুলডাউন",
    limitsTitle: "আপনার অ্যালার্ট সীমা",
    limitsLead: "সীমা আপনার হাতে। এর বেশি, এর দূরে বা নিরব সময়ে আমরা অ্যালার্ট পাঠাব না।",
    quietHours: "নিরব সময়",
    quietHint: "জরুরি অবস্থা ছাড়া এই সময়ে কোনো অ্যালার্ট আসবে না। ফাঁকা রাখলে সবসময় খোলা থাকবে।",
    maxKm: "সর্বোচ্চ দূরত্ব",
    perWeek: "সপ্তাহে সর্বোচ্চ অ্যালার্ট",
    language: "ভাষা",
    signOut: "সাইন আউট",
    activeMissions: "চলমান ও উত্তর দেওয়া মিশন",
  },
};
