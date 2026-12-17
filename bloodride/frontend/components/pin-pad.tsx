"use client";

import { useEffect, useRef } from "react";
import { banglaNumber, useLang } from "@/lib/i18n";

export type PinPadProps = {
  value: string;
  onChange: (val: string) => void;
  length?: 4 | 6;
  disabled?: boolean;
  ariaLabel?: string;
  autoFocus?: boolean;
  onComplete?: (val: string) => void;
  dark?: boolean;
};

/** Tactile auto-advancing numeric PIN pad supporting single-digit tap, paste, SMS OTP, and E2E fill. */
export default function PinPad({
  value,
  onChange,
  length = 4,
  disabled = false,
  ariaLabel,
  autoFocus = false,
  onComplete,
  dark = false,
}: PinPadProps) {
  // A screen reader says these out loud, so the caller's label and the word "digit" are both spoken
  // in the reader's language: "৪ সংখ্যার পিকআপ কোড, digit 1 of 4" is half English.
  const { tx } = useLang();
  const groupLabel = ariaLabel ?? tx("Verification code", "যাচাই কোড");
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const cleanValue = value.replace(/\D/g, "").slice(0, length);
  const latestValueRef = useRef(cleanValue);
  useEffect(() => {
    latestValueRef.current = cleanValue;
  }, [cleanValue]);

  useEffect(() => {
    if (!autoFocus || disabled) return;
    const filledCount = inputRefs.current.filter((el) => Boolean(el?.value)).length;
    const focusIdx = Math.min(filledCount, length - 1);
    const el = inputRefs.current[focusIdx];
    if (el) el.focus();
  }, [autoFocus, disabled, length]);

  function commitValue(next: string, nextFocusIdx?: number) {
    const prev = latestValueRef.current;
    latestValueRef.current = next;
    onChange(next);
    if (nextFocusIdx != null) {
      const target = inputRefs.current[Math.max(0, Math.min(length - 1, nextFocusIdx))];
      target?.focus();
    }
    if (next.length === length && next !== prev) {
      onComplete?.(next);
    }
  }

  function handleChange(index: number, raw: string) {
    const cur = latestValueRef.current;
    const digits = raw.replace(/\D/g, "");
    if (digits.length === 0) {
      const next = cur.slice(0, index) + cur.slice(index + 1);
      latestValueRef.current = next;
      onChange(next);
      return;
    }

    if (digits.length > 1) {
      const next =
        index === 0
          ? digits.slice(0, length)
          : (cur.slice(0, index) + digits).replace(/\D/g, "").slice(0, length);
      commitValue(next, Math.min(next.length, length - 1));
      return;
    }

    const writeIdx = Math.min(index, cur.length);
    const chars = Array.from({ length }, (_, idx) => cur[idx] ?? "");
    chars[writeIdx] = digits;
    const next = chars.join("").slice(0, length);
    const focusTarget = writeIdx < length - 1 ? writeIdx + 1 : length - 1;
    commitValue(next, focusTarget);
  }

  function handlePaste(index: number, e: React.ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "");
    if (!pasted) return;
    e.preventDefault();
    const cur = latestValueRef.current;
    const next =
      index === 0
        ? pasted.slice(0, length)
        : (cur.slice(0, index) + pasted).replace(/\D/g, "").slice(0, length);
    commitValue(next, Math.min(next.length, length - 1));
  }

  function handleKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    const cur = latestValueRef.current;
    if (e.key === "Backspace") {
      const currentChar = cur[index] ?? "";
      if (currentChar) {
        e.preventDefault();
        const next = cur.slice(0, index) + cur.slice(index + 1);
        latestValueRef.current = next;
        onChange(next);
        return;
      }
      if (index > 0) {
        e.preventDefault();
        const next = cur.slice(0, index - 1) + cur.slice(index);
        latestValueRef.current = next;
        onChange(next);
        inputRefs.current[index - 1]?.focus();
      }
      return;
    }
    if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
      return;
    }
    if (e.key === "ArrowRight" && index < length - 1) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  }

  return (
    <div className={`pin-pad${dark ? " dark" : ""}`} role="group" aria-label={groupLabel}>
      {Array.from({ length }, (_, index) => {
        const digit = cleanValue[index] ?? "";
        return (
          <input
            key={index}
            ref={(el) => {
              inputRefs.current[index] = el;
            }}
            type="text"
            className="pin-pad-slot"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete={index === 0 ? "one-time-code" : "off"}
            maxLength={index === 0 ? length : 1}
            disabled={disabled}
            value={digit}
            aria-label={tx(
              `${groupLabel}, digit ${index + 1} of ${length}`,
              `${groupLabel}, ${banglaNumber(index + 1)} নম্বর ঘর, মোট ${banglaNumber(length)}`,
            )}
            onFocus={(e) => {
              const curLen = latestValueRef.current.length;
              if (index > curLen) {
                inputRefs.current[curLen]?.focus();
                return;
              }
              e.currentTarget.select();
            }}
            onChange={(e) => handleChange(index, e.target.value)}
            onPaste={(e) => handlePaste(index, e)}
            onKeyDown={(e) => handleKeyDown(index, e)}
          />
        );
      })}
    </div>
  );
}
