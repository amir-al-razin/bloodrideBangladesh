"use client";

import { useLang } from "@/lib/i18n";

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  const { tx } = useLang();
  return (
    <main className="container narrow stack">
      <h1>{tx("Something went wrong", "কিছু একটা সমস্যা হয়েছে")}</h1>
      <p className="lead">{tx("Your information is safe. Try again.", "আপনার তথ্য নিরাপদ আছে। আবার চেষ্টা করুন।")}</p>
      <div className="row">
        <button type="button" className="btn red" onClick={() => retry()}>
          {tx("Try again", "আবার চেষ্টা করুন")}
        </button>
      </div>
    </main>
  );
}
