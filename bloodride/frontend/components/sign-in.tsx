"use client";

import { useState } from "react";
import PinPad from "@/components/pin-pad";
import { errorText, useLang } from "@/lib/i18n";
import { post, requestOtp, verifyOtp } from "@/lib/api";

/** Phone + password sign-in (default) with slim segmented SMS OTP toggle. */
export default function SignIn({ onDone, hint }: { onDone: () => void; hint?: string }) {
  const { lang, tx } = useLang();
  const [mode, setMode] = useState<"password" | "otp">("password");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await post("/api/auth/login", { phone, password });
      onDone();
    } catch (err) {
      setError(errorText(err, lang));
    } finally {
      setBusy(false);
    }
  }

  async function sendLoginOtp() {
    setBusy(true);
    setError("");
    setDevOtp(null);
    try {
      const res = await requestOtp(phone, "login");
      setOtpSent(true);
      setDevOtp(res.dev_otp ?? null);
    } catch (err) {
      setError(errorText(err, lang));
    } finally {
      setBusy(false);
    }
  }

  async function submitOtp(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await verifyOtp(phone, otpCode, "login");
      onDone();
    } catch (err) {
      setError(errorText(err, lang));
    } finally {
      setBusy(false);
    }
  }

  function switchMode(next: "password" | "otp") {
    if (next === mode) return;
    setMode(next);
    setError("");
    setOtpSent(false);
    setOtpCode("");
    setDevOtp(null);
  }

  const modeSwitcher = (
    <div style={{ marginBottom: 18 }}>
      <div className="seg-track" role="tablist" aria-label={tx("Sign-in method", "সাইন ইন করার ধরন")}>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "password"}
          className={`seg-opt ${mode === "password" ? "on" : ""}`}
          onClick={() => switchMode("password")}
        >
          {tx("Password", "পাসওয়ার্ড")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "otp"}
          className={`seg-opt ${mode === "otp" ? "on" : ""}`}
          onClick={() => switchMode("otp")}
        >
          {tx("SMS code (OTP)", "এসএমএস কোড (OTP)")}
        </button>
      </div>
    </div>
  );

  if (mode === "otp") {
    return (
      <div>
        {modeSwitcher}
        <form onSubmit={submitOtp}>
          <label className="field">
            <span>{tx("Mobile number", "মোবাইল নম্বর")}</span>
            <input
              className="input tabular"
              inputMode="tel"
              autoComplete="tel"
              placeholder="01712345678"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </label>

          {!otpSent ? (
            <button
              type="button"
              className="btn block"
              style={{ marginTop: 18 }}
              disabled={busy || !phone.trim()}
              onClick={sendLoginOtp}
            >
              {busy ? tx("Sending...", "পাঠানো হচ্ছে...") : tx("Send SMS code", "এসএমএস কোড পাঠান")}
            </button>
          ) : (
            <>
              <div className="field">
                <span>{tx("6-digit SMS code", "৬ সংখ্যার এসএমএস কোড")}</span>
                <PinPad
                  length={6}
                  value={otpCode}
                  onChange={setOtpCode}
                  disabled={busy}
                  autoFocus
                  ariaLabel={tx("6-digit SMS code", "৬ সংখ্যার এসএমএস কোড")}
                />
              </div>
              {devOtp && (
                <p className="small tabular" style={{ marginTop: 8 }}>
                  {tx("Sandbox OTP", "স্যান্ডবক্স OTP")}: <b>{devOtp}</b>
                </p>
              )}
              <div className="row" style={{ marginTop: 18 }}>
                <button
                  type="submit"
                  className="btn"
                  style={{ flex: 1 }}
                  disabled={busy || otpCode.length < 4}
                >
                  {busy
                    ? tx("Verifying...", "যাচাই করা হচ্ছে...")
                    : tx("Verify and sign in", "যাচাই করে সাইন ইন করুন")}
                </button>
                <button
                  type="button"
                  className="btn ghost sm"
                  disabled={busy}
                  onClick={sendLoginOtp}
                >
                  {tx("Resend", "আবার পাঠান")}
                </button>
              </div>
            </>
          )}

          {error && <p className="error" role="alert">{error}</p>}
        </form>
      </div>
    );
  }

  return (
    <div>
      {modeSwitcher}
      <form onSubmit={submitPassword}>
        <label className="field">
          <span>{tx("Mobile number", "মোবাইল নম্বর")}</span>
          <input
            className="input tabular"
            inputMode="tel"
            autoComplete="tel"
            placeholder="01712345678"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </label>
        <label className="field">
          <span>{tx("Password", "পাসওয়ার্ড")}</span>
          <input
            className="input"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {hint && <p className="small" style={{ marginTop: 10 }}>{hint}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="btn block" style={{ marginTop: 20 }} disabled={busy}>
          {busy ? tx("Signing in...", "সাইন ইন হচ্ছে...") : tx("Sign in", "সাইন ইন")}
        </button>
      </form>
    </div>
  );
}
