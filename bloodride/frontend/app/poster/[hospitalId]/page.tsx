"use client";

import { Suspense } from "react";
import { useLang } from "@/lib/i18n";
import Poster from "./poster";

export default function PosterPage() {
  const { tx } = useLang();
  return (
    <Suspense fallback={<p className="muted">{tx("Loading poster...", "পোস্টার লোড হচ্ছে...")}</p>}>
      <Poster />
    </Suspense>
  );
}
