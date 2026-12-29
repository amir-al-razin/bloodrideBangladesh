"use client";

import PinPad from "@/components/pin-pad";
import { formatCountdown, post } from "@/lib/api";
import { errorText, useLang } from "@/lib/i18n";
import RiderMap from "./rider-map";

export type ActiveTripSummary = {
  mission_id: number;
  status: string;
  blood_group: string;
  urgency: string;
  hospital: string;
  hospital_address: string;
  donor_km: string;
  fare_bdt: number;
  est_km: string;
  est_min: number;
  pickup_at: string | null;
  checklist_at: string | null;
  rest_minutes: number;
  donated_at: string | null;
  return_eligible?: boolean;
  code_attempts: number;
  code_locked_at: string | null;
  donor_phone: string | null;
  rest_minutes_left: number;
};

export type ActiveTripDetail = {
  mission_id: number;
  status: string;
  travel_mode: string | null;
  pickup_at: string | null;
  checklist_at: string | null;
  rest_minutes: number;
  donated_at: string | null;
  return_eligible?: boolean;
  code_attempts: number;
  code_locked_at: string | null;
  rest_minutes_left: number;
  donor_first_name: string;
  pickup_landmark: string | null;
  donor_phone: string | null;
  blood_group: string;
  urgency: string;
  hospital: string;
  hospital_address: string;
  lat: number;
  lng: number;
  rider_lat: number | null;
  rider_lng: number | null;
  donor_lat: number | null;
  donor_lng: number | null;
  pickup_location_shared: boolean;
  quoted_fare_bdt: number | null;
  est_km: string | null;
  est_min: number | null;
};

const STATUS_LABEL: Record<string, [string, string]> = {
  reserved: ["Assigned to you", "আপনাকে দেওয়া হয়েছে"],
  en_route: ["On the way to donor", "ডোনারকে আনতে যাচ্ছেন"],
  at_hospital: ["At the blood bank", "হাসপাতালে যাচ্ছেন"],
  donated: ["Donation complete", "রক্তদান সম্পন্ন"],
  resting: ["Donor resting (20 min)", "ডোনার বিশ্রামে আছেন"],
  returning: ["Taking donor home", "ডোনারকে বাসায় পৌঁছে দিচ্ছেন"],
  completed: ["Completed", "সম্পন্ন"],
  cancelled: ["Not today - return ride needed", "আজ নয় - ফেরার রাইড দরকার"],
  failed_screening: ["Not eligible today - return ride needed", "আজ সম্ভব নয় - ফেরার রাইড দরকার"],
};

type Props = {
  activeTrip: ActiveTripSummary;
  detail: ActiveTripDetail | null;
  coords: { lat: number; lng: number } | null;
  opsContact: { name?: string | null; phone?: string | null } | null;
  busy: boolean;
  setBusy: (b: boolean) => void;
  error: string;
  setError: (e: string) => void;
  setNote: (n: string) => void;
  pinEntry: string;
  setPinEntry: (p: string) => void;
  check: { helmet: boolean; phone_charged: boolean };
  updateCheck: (next: { helmet: boolean; phone_charged: boolean }) => void;
  restSecondsLeft: number;
  onSubmitCode: (missionId: number, action: "pickup" | "drop-off") => Promise<void>;
  onRefreshGps: (reportToServer: boolean) => void;
  onReload: (lat?: number, lng?: number) => void;
};

export default function ActiveTripCockpit({
  activeTrip,
  detail,
  coords,
  opsContact,
  busy,
  setBusy,
  error,
  setError,
  setNote,
  pinEntry,
  setPinEntry,
  check,
  updateCheck,
  restSecondsLeft,
  onSubmitCode,
  onRefreshGps,
  onReload,
}: Props) {
  const { lang, tx } = useLang();

  return (
    <section className="stack" aria-labelledby="active-trip">
      <div className="spread">
        <h2 id="active-trip">
          {activeTrip.status === "en_route" && activeTrip.pickup_at
            ? tx("Taking donor to hospital", "ডোনারকে হাসপাতালে নিয়ে যাচ্ছেন")
            : STATUS_LABEL[activeTrip.status]
            ? tx(STATUS_LABEL[activeTrip.status][0], STATUS_LABEL[activeTrip.status][1])
            : activeTrip.status}
        </h2>
        <span className="pill-badge crimson">{activeTrip.blood_group}</span>
      </div>

      {detail && (
        <>
          <RiderMap
            hospitalLat={Number(detail.lat)}
            hospitalLng={Number(detail.lng)}
            hospitalName={detail.hospital}
            bloodGroup={activeTrip.blood_group}
            riderLat={coords?.lat ?? (detail.rider_lat != null ? Number(detail.rider_lat) : null)}
            riderLng={coords?.lng ?? (detail.rider_lng != null ? Number(detail.rider_lng) : null)}
            donorLat={detail.donor_lat != null ? Number(detail.donor_lat) : null}
            donorLng={detail.donor_lng != null ? Number(detail.donor_lng) : null}
            status={activeTrip.status}
            pickupAt={activeTrip.pickup_at}
            pickupLabel={detail.donor_first_name}
            fareBdt={activeTrip.fare_bdt}
            estKm={activeTrip.est_km}
            estMin={activeTrip.est_min}
          />

          <div className="nav-action-bar" role="group" aria-label={tx("Trip quick actions", "দ্রুত কাজ")}>
            <a
              href={
                activeTrip.status === "en_route" &&
                !activeTrip.pickup_at &&
                detail.donor_lat != null &&
                detail.donor_lng != null
                  ? `https://www.google.com/maps/dir/?api=1&destination=${detail.donor_lat},${detail.donor_lng}&travelmode=two-wheeler`
                  : `https://www.google.com/maps/dir/?api=1&destination=${detail.lat},${detail.lng}&travelmode=two-wheeler`
              }
              target="_blank"
              rel="noopener noreferrer"
              className="btn red"
            >
              {activeTrip.status === "en_route" && !activeTrip.pickup_at && detail.donor_lat != null
                ? tx("Directions to donor", "ডোনারের কাছে যাওয়ার রুট")
                : tx("Directions to hospital", "হাসপাতালে যাওয়ার রুট")}
            </a>
            {activeTrip.donor_phone && activeTrip.status === "en_route" && !activeTrip.pickup_at && (
              <a className="btn secondary" href={`tel:${activeTrip.donor_phone}`}>
                {tx("Call donor", "ডোনারকে কল")}
              </a>
            )}
            {opsContact?.phone && (
              <a className="btn secondary" href={`tel:${opsContact.phone}`}>
                {tx("Call Ops", "অপস-কে কল করুন")}
              </a>
            )}
            <button
              type="button"
              className="btn secondary"
              onClick={() => onRefreshGps(true)}
            >
              {tx("Refresh GPS", "জিপিএস রিফ্রেশ")}
            </button>
          </div>
        </>
      )}

      {detail && activeTrip.status === "en_route" && !activeTrip.pickup_at && detail.donor_lat == null && (
        <p className="notice" role="status">
          {tx(
            "The donor has not shared a map pin. Call them to ask where to come.",
            "ডোনার ম্যাপ পিন শেয়ার করেননি। কোথায় আসবেন জানতে তাঁকে কল করুন।",
          )}
        </p>
      )}

      <div className="dark-card">
        <h3>{activeTrip.hospital}</h3>
        <p className="small" style={{ marginTop: 3 }}>{activeTrip.hospital_address}</p>
        {detail && (
          <p className="small" style={{ marginTop: 3 }}>
            {tx("Donor", "ডোনার")}: <strong style={{ color: "#ffffff" }}>{detail.donor_first_name}</strong>
            {detail.pickup_landmark ? ` - ${tx("Landmark", "চিহ্ন")}: ${detail.pickup_landmark}` : ""}
          </p>
        )}
        <div className="row" style={{ gap: 8, marginTop: 12 }}>
          <span className="pill-badge">
            {tx(`${activeTrip.est_km} km, about ${activeTrip.est_min} min`, `${activeTrip.est_km} কিমি, প্রায় ${activeTrip.est_min} মিনিট`)}
          </span>
          <span className="pill-badge">{tx("Ride there", "যাওয়া")}: Tk {activeTrip.fare_bdt}</span>
          <span className="pill-badge">{tx("Ride home", "ফেরা")}: Tk {activeTrip.fare_bdt}</span>
        </div>

        {error && (
          <div
            style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
            role="alert"
          >
            <span className="pill-badge crimson">{tx("Needs attention", "দৃষ্টি দিন")}</span>
            <p className="small" style={{ marginTop: 8 }}>{error}</p>
          </div>
        )}

        {/* Strictly scoped pre-pickup 1-tap call: disappears once pickup_at is set */}
        {activeTrip.donor_phone && activeTrip.status === "en_route" && !activeTrip.pickup_at && (
          <div
            className="spread"
            style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
          >
            <div>
              <b style={{ display: "block" }}>{tx("Call donor for pickup", "পিকআপের জন্য ডোনারকে কল")}</b>
              <span className="small">
                {tx(
                  "One tap. This number disappears the moment pickup is confirmed.",
                  "এক ট্যাপেই কল। পিকআপ নিশ্চিত হওয়ার সঙ্গে সঙ্গে নম্বরটি আর দেখা যাবে না।",
                )}
              </span>
            </div>
            <a className="btn" href={`tel:${activeTrip.donor_phone}`}>{tx("Call donor", "ডোনারকে কল")}</a>
          </div>
        )}

        {/* Mandatory pre-pickup safety checklist (BR033) */}
        {activeTrip.status === "en_route" && !activeTrip.checklist_at && (
          <div
            style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
            className="stack"
          >
            <h3>{tx("Safety checklist", "নিরাপত্তা চেকলিস্ট")}</h3>
            <label className="check">
              <input
                type="checkbox"
                checked={check.helmet}
                onChange={(e) => updateCheck({ ...check, helmet: e.target.checked })}
              />
              <span>{tx("Spare helmet ready in box", "ডোনারের জন্য অতিরিক্ত হেলমেট আছে")}</span>
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={check.phone_charged}
                onChange={(e) => updateCheck({ ...check, phone_charged: e.target.checked })}
              />
              <span>{tx("Phone charged for GPS and route", "ফোন চার্জ আছে, জিপিএস ও রুট চলবে")}</span>
            </label>
            <button
              className="btn red"
              type="button"
              disabled={!check.helmet || !check.phone_charged || busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await post(`/api/rider/trips/${activeTrip.mission_id}/checklist`, check);
                  setNote(tx("Checklist saved. Proceed to donor pickup.", "চেকলিস্ট সংরক্ষিত। ডোনার পিকআপে যান।"));
                  try {
                    window.localStorage.removeItem(`br_rider_checklist_${activeTrip.mission_id}`);
                  } catch {
                    // nothing to clean up
                  }
                  onReload(coords?.lat, coords?.lng);
                } catch (err) {
                  setError(errorText(err, lang));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {tx("Save checklist", "চেকলিস্ট সংরক্ষণ")}
            </button>
          </div>
        )}

        {/* Code lockout */}
        {activeTrip.code_locked_at && (
          <div
            style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
            role="alert"
          >
            <span className="pill-badge crimson">{tx("Code entry locked", "কোড এন্ট্রি লক")}</span>
            <p className="small" style={{ marginTop: 8 }}>
              {tx(
                "Five incorrect attempts locked this trip. Contact BloodRide ops for manual verification.",
                "পাঁচবার ভুল কোডে এই ট্রিপ লক হয়েছে। হাতে যাচাইয়ের জন্য BloodRide অপস টিমকে জানান।",
              )}
            </p>
          </div>
        )}

        {/* Pickup code entry: the rider types digits, never sees a code */}
        {activeTrip.status === "en_route" && !activeTrip.pickup_at && !activeTrip.code_locked_at && (
          <div
            style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
            className="stack"
          >
            <h3>{tx("Donor pickup code", "ডোনারের পিকআপ কোড")}</h3>
            <p className="small">
              {tx(
                `Ask ${detail?.donor_first_name ?? "the donor"} to read the 4 digits from their screen when you arrive.`,
                `পৌঁছে ${detail?.donor_first_name ?? "ডোনারকে"} তাঁর স্ক্রিন থেকে ৪টি সংখ্যা বলতে বলুন।`,
              )}
              {activeTrip.code_attempts > 0
                ? ` (${activeTrip.code_attempts}/5 ${tx("attempts used", "চেষ্টা ব্যবহৃত")})`
                : ""}
            </p>
            {!activeTrip.checklist_at && (
              <p className="small" role="status">
                {tx("Save the safety checklist above first.", "আগে উপরের নিরাপত্তা চেকলিস্ট সংরক্ষণ করুন।")}
              </p>
            )}
            <div className="row" style={{ alignItems: "center" }}>
              <PinPad
                length={4}
                dark
                ariaLabel={tx("Donor 4-digit pickup code", "ডোনারের ৪ সংখ্যার পিকআপ কোড")}
                value={pinEntry}
                onChange={setPinEntry}
                disabled={busy}
              />
              <button
                className="btn red lg"
                type="button"
                disabled={pinEntry.length !== 4 || busy || !activeTrip.checklist_at}
                onClick={() => onSubmitCode(activeTrip.mission_id, "pickup")}
              >
                {tx("Confirm pickup", "পিকআপ নিশ্চিত করুন")}
              </button>
            </div>
          </div>
        )}

        {activeTrip.status === "en_route" && activeTrip.pickup_at && (
          <div
            style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
            role="status"
          >
            <span className="pill-badge emerald">{tx("Picked up", "পিকআপ সম্পন্ন")}</span>
            <p className="small" style={{ marginTop: 8 }}>
              {tx(
                `Take ${detail?.donor_first_name ?? "the donor"} safely to the blood bank counter at ${activeTrip.hospital}.`,
                `${detail?.donor_first_name ?? "ডোনারকে"} নিরাপদে ${activeTrip.hospital}-এর ব্লাড ব্যাংক কাউন্টারে নিয়ে যান।`,
              )}
            </p>
          </div>
        )}

        {/* Mandatory 20-minute donor rest lock */}
        {activeTrip.status === "resting" && (
          <div
            style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
            className="stack"
          >
            <div className="spread">
              <div>
                <h3>
                  {restSecondsLeft > 0
                    ? tx("Donor resting", "ডোনারের বিশ্রাম চলছে")
                    : tx("Rest period complete", "বিশ্রাম শেষ")}
                </h3>
                <p className="small">
                  {restSecondsLeft > 0
                    ? tx(
                        "Wait until the 20-minute rest timer finishes before unlocking the return ride.",
                        "২০ মিনিটের বিশ্রাম শেষ না হওয়া পর্যন্ত ফেরার রাইড খোলা যাবে না।",
                      )
                    : tx("You can unlock the return ride now.", "এখন ফেরার রাইড খুলে দিতে পারেন।")}
                </p>
              </div>
              <span
                className="code-readout tabular"
                style={{ background: "#ffffff", color: "var(--ink)", fontSize: "2rem", letterSpacing: "0.06em" }}
              >
                {formatCountdown(restSecondsLeft)}
              </span>
            </div>
            <button
              className="btn red lg block"
              type="button"
              disabled={restSecondsLeft > 0 || busy}
              onClick={async () => {
                setError("");
                setNote("");
                setBusy(true);
                try {
                  const r = await post<{ fare_bdt: number }>(`/api/rider/trips/${activeTrip.mission_id}/return`);
                  setNote(tx(`Return ride unlocked. Ride home fare Tk ${r.fare_bdt}.`, `ফেরার রাইড চালু। ফেরার ভাড়া Tk ${r.fare_bdt}।`));
                  onReload(coords?.lat, coords?.lng);
                } catch (err) {
                  setError(errorText(err, lang));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {restSecondsLeft > 0
                ? tx(`Locked (${formatCountdown(restSecondsLeft)})`, `লক (${formatCountdown(restSecondsLeft)})`)
                : tx("Unlock return ride", "ফেরার রাইড খুলুন")}
            </button>
          </div>
        )}

        {/* Return ride after not_today / cannot_accept (S-4: no 20-min rest required) */}
        {activeTrip.return_eligible &&
          (activeTrip.status === "cancelled" || activeTrip.status === "failed_screening") && (
            <div
              style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
              className="stack"
            >
              <div>
                <h3>{tx("Return ride home", "বাসায় ফেরার রাইড")}</h3>
                <p className="small">
                  {tx(
                    "No donation was recorded today, so there is no 20-minute wait. Unlock the return ride to take the donor safely home and earn the ride home fare.",
                    "আজ রক্তদান হয়নি, তাই ২০ মিনিট অপেক্ষার দরকার নেই। ডোনারকে নিরাপদে বাসায় পৌঁছে দিতে এবং ফেরার ভাড়া পেতে ফেরার রাইড খুলুন।",
                  )}
                </p>
              </div>
              <button
                className="btn red lg block"
                type="button"
                disabled={busy}
                onClick={async () => {
                  setError("");
                  setNote("");
                  setBusy(true);
                  try {
                    const r = await post<{ fare_bdt: number }>(`/api/rider/trips/${activeTrip.mission_id}/return`);
                    setNote(tx(`Return ride unlocked. Ride home fare Tk ${r.fare_bdt}.`, `ফেরার রাইড চালু। ফেরার ভাড়া Tk ${r.fare_bdt}।`));
                    onReload(coords?.lat, coords?.lng);
                  } catch (err) {
                    setError(errorText(err, lang));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {tx("Unlock return ride home", "ফেরার রাইড খুলুন")}
              </button>
            </div>
          )}

        {/* Drop-off code entry: the rider types digits, never sees a code */}
        {activeTrip.status === "returning" && !activeTrip.code_locked_at && (
          <div
            style={{ borderTop: "1px solid rgba(255, 255, 255, 0.14)", marginTop: 16, paddingTop: 16 }}
            className="stack"
          >
            <h3>{tx("Donor drop-off code", "ডোনারের ড্রপ-অফ কোড")}</h3>
            <p className="small">
              {tx(
                `Ask ${detail?.donor_first_name ?? "the donor"} to read the 4 digits once you reach the drop-off point.`,
                `ড্রপ-অফের জায়গায় পৌঁছে ${detail?.donor_first_name ?? "ডোনারকে"} ৪টি সংখ্যা বলতে বলুন।`,
              )}
              {activeTrip.code_attempts > 0
                ? ` (${activeTrip.code_attempts}/5 ${tx("attempts used", "চেষ্টা ব্যবহৃত")})`
                : ""}
            </p>
            <div className="row" style={{ alignItems: "center" }}>
              <PinPad
                length={4}
                dark
                ariaLabel={tx("Donor 4-digit drop-off code", "ডোনারের ৪ সংখ্যার ড্রপ-অফ কোড")}
                value={pinEntry}
                onChange={setPinEntry}
                disabled={busy}
              />
              <button
                className="btn red lg"
                type="button"
                disabled={pinEntry.length !== 4 || busy}
                onClick={() => onSubmitCode(activeTrip.mission_id, "drop-off")}
              >
                {tx("Confirm drop-off", "ড্রপ-অফ নিশ্চিত করুন")}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
