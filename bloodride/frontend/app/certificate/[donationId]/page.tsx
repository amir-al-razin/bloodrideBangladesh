import { Suspense } from "react";
import LoadingCards from "@/components/loading";
import Certificate from "./certificate";

export const metadata = { title: "Certificate · BloodRide BD" };

export default function CertificatePage() {
  return (
    <main className="container narrow">
      <Suspense fallback={<LoadingCards rows={2} />}>
        <Certificate />
      </Suspense>
    </main>
  );
}
