// Fetch helpers and shared TypeScript contracts for BloodRide BD.
// All calls go to /api/* on this server, which Next.js forwards to FastAPI.

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

const UNREACHABLE = "Can’t reach BloodRide right now. Check your connection and try again.";

const CODE_MESSAGES: Record<string, string> = {
  code_locked: "Code entry locked after 5 failed attempts. Contact ops.",
  BR039: "Code entry locked after 5 failed attempts. Contact ops.",
  phone_in_message: "Phone numbers cannot be shared in masked chat.",
  BR045: "Phone numbers cannot be shared in masked chat.",
  BR046: "This action is not allowed in the current state.",
  insufficient_stock: "Not enough hospital stock units available for this request.",
  BR047: "Not enough hospital stock units available for this request.",
};

export function formatApiError(err: unknown): string {
  if (err instanceof ApiError) {
    return CODE_MESSAGES[err.code] ?? err.message;
  }
  if (err instanceof TypeError) return UNREACHABLE; // fetch() itself failed: offline or server gone
  if (err instanceof Error) return err.message;
  return "Something went wrong, please try again";
}

async function handle<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const d = body?.detail;
    if (d && typeof d === "object" && !Array.isArray(d)) {
      const code = String(d.error ?? "error");
      const msg = String(d.message ?? CODE_MESSAGES[code] ?? "Something went wrong, please try again");
      throw new ApiError(res.status, code, msg);
    }
    if (Array.isArray(d) && d[0]?.msg) {
      const field = d[0].loc?.slice(-1)[0];
      throw new ApiError(res.status, "invalid_input", `${field ? String(field).replace(/_/g, " ") + ": " : ""}${d[0].msg}`);
    }
    // A 5xx with no JSON detail is the proxy saying the API is not there.
    if (res.status >= 500) throw new ApiError(res.status, "unreachable", UNREACHABLE);
    throw new ApiError(res.status, "error", "Something went wrong, please try again");
  }
  return body as T;
}

export async function get<T>(path: string, headers?: HeadersInit): Promise<T> {
  return handle<T>(await fetch(path, { headers, cache: "no-store" }));
}

export async function post<T>(path: string, body?: unknown, headers?: HeadersInit): Promise<T> {
  return handle<T>(await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body ?? {}),
  }));
}

export async function del<T>(path: string): Promise<T> {
  return handle<T>(await fetch(path, { method: "DELETE" }));
}

export async function postForm<T>(path: string, form: FormData): Promise<T> {
  return handle<T>(await fetch(path, { method: "POST", body: form }));
}

// Same shape in both languages; only the month is spoken. A caller that has the React language
// passes it in; the storage read stays only as a fallback for a caller that has no lang.
type DateLang = "en" | "bn";

function storedLang(): DateLang {
  try {
    const stored = window.localStorage.getItem("bloodride_lang");
    return stored === "bn" ? "bn" : "en";
  } catch {
    return "en";
  }
}

export const MONTHS_BN = ["জানু", "ফেব্রু", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টে", "অক্টো", "নভে", "ডিসে"];

export type WhenOptions = { withYear?: boolean; dateOnly?: boolean };

/**
 * "17 Dec, 07:38" (or "17 Dec" / "17 Dec 2026" when `dateOnly: true`). In Bangla the month speaks
 * Bangla. `withYear` is for anything that can outlive the current year or is read years later.
 */
export function when(iso: string | null | undefined, lang?: DateLang, opts: WhenOptions = {}): string {
  if (!iso) return "";
  const raw = String(iso);
  const d = new Date(opts.dateOnly && raw.length <= 10 ? `${raw}T00:00:00` : raw.replace(" ", "T"));
  if (isNaN(d.getTime())) return raw;
  const chosen = lang ?? (typeof window !== "undefined" ? storedLang() : "en");
  if (chosen === "bn") {
    const year = opts.withYear ? ` ${d.getFullYear()}` : "";
    const datePart = `${d.getDate()} ${MONTHS_BN[d.getMonth()]}${year}`;
    if (opts.dateOnly) return datePart;
    const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    return `${datePart}, ${time}`;
  }
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    ...(opts.withYear ? { year: "numeric" } : {}),
    ...(opts.dateOnly ? {} : { hour: "2-digit", minute: "2-digit" }),
  });
}

/** "07:38" from an ISO timestamp. */
export function formatClockTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(String(iso).replace(" ", "T"));
  if (isNaN(d.getTime())) return String(iso);
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** "MM:SS" countdown for rest locks and verification timers. */
export function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export const GROUPS = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"] as const;
export type BloodGroup = (typeof GROUPS)[number];

export type BloodComponent =
  | "whole_blood"
  | "rcc"
  | "plt_apheresis"
  | "plt_conc"
  | "ffp"
  | "cryo"
  | "prp";

export const COMPONENTS: { value: BloodComponent; label: string; short: string }[] = [
  { value: "whole_blood", label: "Whole Blood", short: "Whole Blood" },
  { value: "rcc", label: "RCC", short: "RCC" },
  { value: "plt_apheresis", label: "Platelet Apheresis", short: "Plt Apheresis" },
  { value: "plt_conc", label: "Platelet Conc.", short: "Plt Conc." },
  { value: "ffp", label: "FFP", short: "FFP" },
  { value: "cryo", label: "Cryo", short: "Cryo" },
  { value: "prp", label: "PRP", short: "PRP" },
];

export function componentLabel(value: string | null | undefined): string {
  if (!value) return "Whole Blood";
  return COMPONENTS.find((c) => c.value === value)?.label ?? value.replace(/_/g, " ");
}

export type RequestMode = "voluntary" | "stock_swap" | "replacement" | "exchange";

export const REQUEST_MODES: { value: RequestMode; label: string; note: string }[] = [
  { value: "voluntary", label: "Voluntary / Escorted", note: "Alert nearby voluntary donors" },
  { value: "stock_swap", label: "Hospital Stock + Replacement", note: "Use shelf stock if available, replace within 24h" },
];

export function requestModeLabel(value: string | null | undefined): string {
  if (!value || value === "voluntary") return "Voluntary / Escorted";
  if (value === "stock_swap" || value === "replacement" || value === "exchange") return "Hospital Stock + Replacement";
  return value.replace(/_/g, " ");
}

export type Hospital = { hospital_id: number; name: string; address: string };

export type Community = { community_id: number; name: string; kind: string };

export type StockEntry = {
  hospital_id?: number;
  hospital?: string;
  component: BloodComponent | string;
  blood_group: BloodGroup | string;
  units_available: number;
  updated_at: string;
};

export type HospitalNearbyResponse = {
  radius_km: number;
  groups: Record<string, number>;
  stock?: StockEntry[];
};

export type CreateRequestResponse = {
  request_id: number;
  tracking_token: string;
  component: string;
  request_mode: string;
  slip_status: string;
  failed_checks: string[] | null;
  near_duplicate_of: number | null;
  doctor_verified: boolean | null;
  dedup_conflict_of: number | null;
  ocr_available: boolean;
};

export type Me = {
  user_id: number;
  full_name: string;
  phone: string;
  account_type: "guest" | "member" | "staff" | "admin" | "leader";
  hospital_id: number | null;
  hospital: string | null;
  is_donor: boolean;
  phone_verified?: boolean;
  must_change_password?: boolean;
};

export type OtpPurpose = "verify_phone" | "login";

export type OtpRequestResponse = {
  sent: boolean;
  cooldown: boolean;
  retry_after: number;
  expires_in_seconds: number;
  resend_in_seconds: number;
  provider: string;
  phone: string;
  purpose: OtpPurpose;
  environment: string;
  dev_otp?: string;
};

export type OtpVerifyResponse = {
  verified: boolean;
  phone: string;
  phone_verified: boolean;
  signed_in: boolean;
  user_id?: number;
  account_type?: Me["account_type"];
};

export type ChangePasswordResponse = {
  changed: boolean;
  must_change_password: boolean;
  phone_verified: boolean;
};

export async function requestOtp(phone: string, purpose: OtpPurpose): Promise<OtpRequestResponse> {
  return post<OtpRequestResponse>("/api/auth/otp/request", { phone, purpose });
}

export async function verifyOtp(phone: string, code: string, purpose: OtpPurpose): Promise<OtpVerifyResponse> {
  return post<OtpVerifyResponse>("/api/auth/otp/verify", { phone, code, purpose });
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<ChangePasswordResponse> {
  return post<ChangePasswordResponse>("/api/auth/change-password", {
    current_password: currentPassword,
    new_password: newPassword,
  });
}

/** The signed-in account, or null when signed out. One in-flight request serves every caller. */
let mePromise: Promise<Me | null> | null = null;

export async function getMe(): Promise<Me | null> {
  if (mePromise) return mePromise;
  mePromise = (async () => {
    try {
      return await get<Me>("/api/auth/me");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return null;
      throw e;
    }
  })().finally(() => {
    // Hold the answer only for the burst of mounts a page load produces, then let the next caller
    // ask again: the session can change under the sandbox without a reload.
    setTimeout(() => {
      mePromise = null;
    }, 0);
  });
  return mePromise;
}

export function daysUntil(isoDate: string | null | undefined): number {
  if (!isoDate) return 0;
  const ms = new Date(isoDate + "T00:00:00").getTime() - new Date(new Date().toDateString()).getTime();
  return Math.max(0, Math.round(ms / 86400000));
}

// ---------- Staff types
export type StaffPending = {
  request_id: number;
  slip_id: number;
  reader_result: string;
  blood_group: string;
  bags_needed: number;
  urgency: string;
  needed_by: string;
  hospital: string;
  requester: string;
  phone: string;
  created_at: string;
  escalated_at: string | null;
  minutes_waiting: number;
  doctor_name?: string | null;
  doctor_reg_no?: string | null;
  issued_on?: string | null;
  detected_component?: string | null;
  slip_patient_uhid?: string | null;
  doctor_verified?: boolean | null;
  near_duplicate_of?: number | null;
  dedup_conflict_of?: number | null;
  component?: string;
  request_mode?: string;
  patient_uhid?: string | null;
  stock_units_available?: number;
  code_locked_at?: string | null;
  code_attempts?: number | null;
};

export type StaffDecided = {
  request_id: number;
  blood_group: string;
  bags_needed: number;
  urgency: string;
  hospital: string;
  status: string;
  slip_status: string;
  approved_at: string | null;
  alerted: number;
  accepted: number;
  rounds?: number;
  radius_km?: number;
  last_widened_at?: string | null;
  reviewed_by: string | null;
  rejected_by?: string | null;
  reviewed_at?: string | null;
  verifier_role?: string | null;
  component?: string;
  request_mode?: string;
  fulfilled_from_stock_at?: string | null;
};

export type FulfillStockResponse = {
  fulfilled: boolean;
  request_id: number;
  remaining_units: number;
  replacement_request_id: number | null;
};

export type CounterMission = {
  mission_id: number;
  request_id: number;
  donor_first_name: string;
  blood_group: string;
  status: string;
  travel_mode: string;
  car_booked_at: string | null;
  pickup_at: string | null;
  donated_at: string | null;
  rest_minutes_left: number | null;
  fare_leg1: number | null;
  fare_leg2: number | null;
  hospital: string;
  code_locked_at?: string | null;
  code_attempts?: number | null;
};

// ---------- Tracking types
export type TrackDonor = {
  mission_id: number;
  donor: string;
  distance_km: string;
  mission_status: string;
  travel_mode: string;
  fare_payer: string;
  car_booked_at?: string | null;
  voucher_approved_at?: string | null;
  voucher_max_bdt?: number | null;
  fare_bdt: number;
  payment_status: string | null;
  payment_method: string | null;
  trx_id: string | null;
  payment_provider: string | null;
  rider: string | null;
  rider_plate: string | null;
  codes_ready: boolean;
  rider_lat: string | null;
  rider_lng: string | null;
  rider_seen_at: string | null;
  hospital_lat: string;
  hospital_lng: string;
  route: { coordinates: [number, number][] } | null;
  route_minutes: number | null;
};

export type TrackBoardData = {
  request_id: number;
  status: string;
  blood_group: string;
  bags_needed: number;
  urgency: string;
  needed_by: string;
  created_at: string;
  hospital: string;
  slip_status: string;
  approved_at: string | null;
  alerted: number;
  seen: number;
  declined: number;
  accepted: number;
  backup: number;
  escalated_at: string | null;
  approval_minutes: number;
  rounds: number;
  max_rounds: number;
  radius_km: number;
  wave_minutes: number;
  last_wave_at: string | null;
  donors: TrackDonor[];
  community: string | null;
  community_verified: boolean;
  needs_fare_help?: boolean;
  component?: string;
  request_mode?: string;
  fulfilled_from_stock_at?: string | null;
};

/** Public address the QR poster and the copied tracking link must use. */
export type PublicConfig = { public_base_url: string };

// ---------- Ops types
export type OpsAttentionItem = {
  kind: string;
  id: number;
  what: string;
  since: string;
  hospital_id: number | null;
  phone?: string | null;
  other_phone?: string | null;
  mission_id?: number | null;
  request_id?: number | null;
  blood_group?: string | null;
  component?: string | null;
  hospital_name?: string | null;
};

export type OpsCharityFund = {
  fund_id: number;
  name: string;
  balance_bdt: number;
  community: string | null;
};

export type OpsCharityLedgerEntry = {
  entry_id: number;
  fund: string;
  entry_type: string;
  amount_bdt: number;
  mission_id: number | null;
  note: string | null;
  created_at: string;
};

export type OpsCharityFundsResponse = {
  funds: OpsCharityFund[];
  ledger: OpsCharityLedgerEntry[];
};

export type OpsCohortDonor = {
  donor_id: number;
  slot_order: number;
  first_name: string;
  blood_group: string;
  next_eligible_date: string | null;
  is_available: boolean;
};

export type OpsCohort = {
  cohort_id: number;
  patient_name: string;
  patient_phone: string;
  patient_uhid: string | null;
  hospital_id: number;
  hospital: string;
  blood_group: string;
  component: string;
  interval_days: number;
  last_transfusion: string | null;
  next_due_date: string;
  active: boolean;
  donors: OpsCohortDonor[];
};

export type OpsTeleRecruitCandidate = {
  donor_id: number;
  full_name: string;
  phone: string;
  blood_group: string;
  distance_km: number | string;
  last_donated: string | null;
};

export type OpsTeleRecruitRequest = {
  request_id: number;
  hospital_id: number;
  hospital: string;
  blood_group: string;
  component: string;
  bags_needed: number;
  urgency: string;
  needed_by: string;
  search_round: number;
  created_at: string;
  candidates: OpsTeleRecruitCandidate[];
};

export type OpsTeleRecruitResponse = {
  count: number;
  requests: OpsTeleRecruitRequest[];
};

// ---------- Leader types
export type LeaderInviteResponse = {
  code: string;
  community_id: number;
  kind: "member" | "family";
  uses: number;
  days: number;
};
