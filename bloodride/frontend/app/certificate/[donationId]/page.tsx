import { Suspense } from "react";
import Bilingual from "@/components/bilingual";
import Certificate from "./certificate";

export const metadata = { title: "Certificate · BloodRide BD" };

export default function CertificatePage() {
  return (
    <main className="container narrow">
      <Suspense fallback={<Bilingual as="p" className="muted" en="Loading..." bn="লোড হচ্ছে..." />}>
        <Certificate />
      </Suspense>
    </main>
  );
}
