import { del, get, post } from "./api";

function urlBase64ToUint8Array(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

export type PushCode =
  | "ok"
  | "unsupported"
  | "insecure"
  | "denied"
  | "unconfigured"
  | "failed"
  | "off"
  | "off_failed";

/** code is what a screen translates; message is the English sentence a caller can print as-is. */
export type PushResult = { ok: boolean; code: PushCode; message: string; detail?: string };

/** Turns on browser notifications for the signed-in account. Returns a message for the user. */
export async function enablePush(): Promise<PushResult> {
  if (typeof window === "undefined") {
    return { ok: false, code: "unsupported", message: "Browser alerts need a browser." };
  }
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    return {
      ok: false,
      code: "unsupported",
      message: "This browser cannot show notifications. Use the Android app or Telegram.",
    };
  }
  if (!window.isSecureContext) {
    return { ok: false, code: "insecure", message: "Notifications need a secure (https) address." };
  }
  if (!("Notification" in window)) {
    return { ok: false, code: "unsupported", message: "This browser has no Notification support." };
  }
  try {
    const permission =
      Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (permission !== "granted") {
      return {
        ok: false,
        code: "denied",
        message: "Notifications are blocked. Allow them in the browser's site settings.",
      };
    }
    const reg = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    const key = await get<{ enabled: boolean; public_key: string }>("/api/push/vapid-public-key");
    if (!key.enabled || !key.public_key) {
      return {
        ok: false,
        code: "unconfigured",
        message: "Browser alerts are not configured on this server.",
      };
    }
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(key.public_key),
    });
    try {
      await post("/api/push/subscribe", sub.toJSON());
    } catch (err) {
      await sub.unsubscribe().catch(() => {});
      throw err;
    }
    return { ok: true, code: "ok", message: "Browser alerts are on for this browser." };
  } catch (err) {
    const detail = err instanceof Error ? err.message : "";
    return {
      ok: false,
      code: "failed",
      detail,
      message: detail ? `This browser would not subscribe: ${detail}` : "This browser would not subscribe.",
    };
  }
}

/** Turns browser notifications off for this browser, locally and on the server. */
export async function disablePush(): Promise<PushResult> {
  try {
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) {
      await del(`/api/push/subscribe?endpoint=${encodeURIComponent(sub.endpoint)}`);
      await sub.unsubscribe();
    }
    return { ok: true, code: "off", message: "Browser alerts are off for this browser." };
  } catch (err) {
    const detail = err instanceof Error ? err.message : "";
    return {
      ok: false,
      code: "off_failed",
      detail,
      message: detail || "Could not turn browser alerts off.",
    };
  }
}
