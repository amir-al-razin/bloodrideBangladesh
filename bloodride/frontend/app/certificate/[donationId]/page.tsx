import { Suspense } from "react";
import Certificate from "./certificate";

export const metadata = { title: "Certificate · BloodRide BD" };

export default function CertificatePage() {
  return (
    <main className="container narrow">
      <Suspense fallback={<p className="muted">Loading…</p>}>
        <Certificate />
      </Suspense>
    </main>
  );
}
