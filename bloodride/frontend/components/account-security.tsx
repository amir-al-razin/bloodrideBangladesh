"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import PinPad from "@/components/pin-pad";
import { errorText, useLang } from "@/lib/i18n";
import {
  changePassword,
  getMe,
  post,
  requestOtp,
  verifyOtp,
  type Me,
} from "@/lib/api";

type AccountSecurityProps = {
  headingLevel?: "h2" | "h3";
  collapsible?: boolean;
  defaultOpen?: boolean;
  onUpdated?: () => void;
};

/** Shared phone OTP verification + password rotation panel for any signed-in account. */
export default function AccountSecurity({
  headingLevel = "h3",
  collapsible = false,
  defaultOpen = false,
  onUpdated,
}: AccountSecurityProps) {
  const { lang, tx } = useLang();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [mustChangePassword, setMustChangePassword] = useState(false);

  const [otpSent, setOtpSent] = useState(false);
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpNote, setOtpNote] = useState("");
  const [otpError, setOtpError] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwNote, setPwNote] = useState("");
  const [pwError, setPwError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getMe()
      .then((u) => {
        if (cancelled || !u) return;
        setMe(u);
        setPhoneVerified(Boolean(u.phone_verified));
        setMustChangePassword(Boolean(u.must_change_password));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!me) return null;

  async function handleSendOtp() {
    if (!me) return;
    setOtpBusy(true);
    setOtpError("");
    setOtpNote("");
    setDevOtp(null);
    try {
      const res = await requestOtp(me.phone, "verify_phone");
      setOtpSent(true);
      setDevOtp(res.dev_otp ?? null);
      setOtpNote(tx(`Verification code sent to ${res.phone}.`, `${res.phone} নম্বরে যাচাই কোড পাঠানো হয়েছে।`));
    } catch (err) {
      setOtpError(errorText(err, lang));
    } finally {
      setOtpBusy(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    if (!me) return;
    setOtpBusy(true);
    setOtpError("");
    setOtpNote("");
    try {
      await verifyOtp(me.phone, otpCode, "verify_phone");
      setPhoneVerified(true);
      setOtpSent(false);
      setOtpCode("");
      setDevOtp(null);
      setOtpNote(tx("Phone number verified.", "ফোন নম্বর যাচাই করা হয়েছে।"));
      onUpdated?.();
    } catch (err) {
      setOtpError(errorText(err, lang));
    } finally {
      setOtpBusy(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError("");
    setPwNote("");
    if (newPassword.length < 8) {
      setPwError(tx("Use at least 8 characters for your new password.", "নতুন পাসওয়ার্ডে অন্তত ৮টি অক্ষর দিন।"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError(tx("New password and confirmation do not match.", "নতুন পাসওয়ার্ড আর নিশ্চিতকরণ মিলছে না।"));
      return;
    }
    setPwBusy(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setMustChangePassword(false);
      setPwNote(tx("Password updated.", "পাসওয়ার্ড পরিবর্তন হয়েছে।"));
      onUpdated?.();
    } catch (err) {
      setPwError(errorText(err, lang));
    } finally {
      setPwBusy(false);
    }
  }

  async function handleSignOut() {
    await post("/api/auth/logout").catch(() => {});
    router.push("/");
    router.refresh();
  }

  const Heading = headingLevel;

  const body = (
    <ul className="divider-list" style={{ marginTop: 14 }}>
      {mustChangePassword && (
        <li role="status" style={{ color: "var(--ochre)", fontWeight: 600 }}>
          {tx(
            "Default password active - change your password before going live.",
            "ডিফল্ট পাসওয়ার্ড চালু আছে - লাইভ করার আগে পাসওয়ার্ড বদলে নিন।",
          )}
        </li>
      )}

      <li>
        <div className="spread">
          <div>
            <b>{tx("Phone verification", "ফোন যাচাই")}</b>
            <span className="small tabular" style={{ display: "block" }}>{me.phone}</span>
          </div>
          {!phoneVerified && (
            <button
              type="button"
              className="btn sm"
              disabled={otpBusy}
              onClick={handleSendOtp}
            >
              {otpBusy
                ? tx("Sending...", "পাঠানো হচ্ছে...")
                : otpSent
                  ? tx("Resend code", "আবার কোড পাঠান")
                  : tx("Send verification code", "যাচাই কোড পাঠান")}
            </button>
          )}
        </div>

        {otpSent && !phoneVerified && (
          <form onSubmit={handleVerifyOtp} className="stack" style={{ gap: 10, marginTop: 12 }}>
            {devOtp && (
              <p className="small tabular">
                {tx("Sandbox OTP", "স্যান্ডবক্স OTP")}: <b>{devOtp}</b>
              </p>
            )}
            <div className="stack" style={{ gap: 12 }}>
              <PinPad
                length={6}
                value={otpCode}
                onChange={setOtpCode}
                disabled={otpBusy}
                autoFocus
                ariaLabel={tx("6-digit verification code", "৬ সংখ্যার যাচাই কোড")}
              />
              <div>
                <button
                  type="submit"
                  className="btn red sm"
                  disabled={otpBusy || otpCode.length < 4}
                >
                  {otpBusy ? tx("Verifying...", "যাচাই হচ্ছে...") : tx("Verify code", "কোড যাচাই করুন")}
                </button>
              </div>
            </div>
          </form>
        )}

        {otpNote && <p className="small" style={{ color: "var(--emerald)", fontWeight: 600, marginTop: 8 }} role="status">{otpNote}</p>}
        {otpError && <p className="error" role="alert">{otpError}</p>}
      </li>

      <li>
        <form onSubmit={handleChangePassword}>
          <b>{tx("Change password", "পাসওয়ার্ড পরিবর্তন")}</b>
          <label className="field">
            <span>{tx("Current password", "বর্তমান পাসওয়ার্ড")}</span>
            <input
              className="input"
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </label>
          <div className="grid two" style={{ marginTop: 12 }}>
            <label className="field" style={{ marginTop: 0 }}>
              <span>{tx("New password (min 8 chars)", "নতুন পাসওয়ার্ড (কমপক্ষে ৮ অক্ষর)")}</span>
              <input
                className="input"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </label>
            <label className="field" style={{ marginTop: 0 }}>
              <span>{tx("Confirm new password", "নতুন পাসওয়ার্ড নিশ্চিত করুন")}</span>
              <input
                className="input"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </label>
          </div>
          {pwNote && <p className="small" style={{ color: "var(--emerald)", fontWeight: 600, marginTop: 10 }} role="status">{pwNote}</p>}
          {pwError && <p className="error" role="alert">{pwError}</p>}
          <button type="submit" className="btn sm" style={{ marginTop: 14 }} disabled={pwBusy}>
            {pwBusy ? tx("Updating...", "আপডেট হচ্ছে...") : tx("Update password", "পাসওয়ার্ড আপডেট করুন")}
          </button>
        </form>
      </li>

      <li>
        <button type="button" className="btn ghost sm" onClick={handleSignOut}>
          {tx("Sign out", "সাইন আউট")}
        </button>
      </li>
    </ul>
  );

  return (
    <section className="card">
      <div className="spread">
        <Heading>{tx("Account security", "অ্যাকাউন্ট নিরাপত্তা")}</Heading>
        {phoneVerified ? (
          <span className="pill-badge emerald">{tx("Phone verified", "ফোন যাচাইকৃত")}</span>
        ) : (
          <span className="pill-badge ochre">{tx("Phone not verified", "ফোন যাচাই বাকি")}</span>
        )}
      </div>

      {collapsible ? (
        <details open={defaultOpen || mustChangePassword} style={{ marginTop: 10 }}>
          <summary style={{ cursor: "pointer", fontWeight: 600, minHeight: 44, display: "flex", alignItems: "center" }}>
            {tx("Verify phone or change password", "ফোন যাচাই করুন বা পাসওয়ার্ড বদলান")}
          </summary>
          {body}
        </details>
      ) : (
        body
      )}
    </section>
  );
}
