import { Suspense } from "react";
import Bilingual from "@/components/bilingual";
import LoadingCards from "@/components/loading";
import DonorView from "./donor-view";

export const metadata = { title: "Donors · BloodRide BD" };

export default function DonorPage() {
  return (
    <main className="container narrow">
      <Bilingual as="h1" en="Give blood when it’s close by" bn="কাছেই রক্ত দিন, যখন ডাক পড়ে" />
      <Bilingual
        as="p"
        className="lead"
        en="You get an alert only for your blood group, near you, from a hospital-approved request."
        bn="শুধু আপনার গ্রুপের রক্ত, কাছেই, হাসপাতাল-অনুমোদিত আবেদনে হলে তবেই অ্যালার্ট পাবেন।"
      />
      <Suspense fallback={<LoadingCards rows={4} />}>
        <DonorView />
      </Suspense>
    </main>
  );
}
