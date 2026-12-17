"use client";

import { Suspense } from "react";
import { useLang } from "@/lib/i18n";
import RequestForm from "./request-form";

export default function RequestPage() {
  const { tx } = useLang();
  return (
    <main className="container">
      <h1>{tx("Find a donor near the hospital", "হাসপাতালের কাছে ডোনার খুঁজুন")}</h1>
      <p className="lead">
        {tx(
          "Request blood in about a minute. Have the doctor’s slip ready.",
          "এক মিনিটেই রক্তের আবেদন করুন। ডাক্তারের স্লিপটি হাতে রাখুন।",
        )}
      </p>
      <Suspense fallback={<div className="card" style={{ marginTop: 24, minHeight: 420 }} />}>
        <RequestForm />
      </Suspense>
    </main>
  );
}
