import { Suspense } from "react";
import Bilingual from "@/components/bilingual";
import LoadingCards from "@/components/loading";
import StaffView from "./staff-view";

export const metadata = { title: "Hospital staff · BloodRide BD" };

export default function StaffPage() {
  return (
    <main className="container">
      <Bilingual as="h1" en="Approve blood requests" bn="রক্তের আবেদন অনুমোদন করুন" />
      <Bilingual
        as="p"
        className="lead"
        en="Hospital staff check the doctor’s slip. When you approve, nearby donors are alerted at once."
        bn="হাসপাতালের স্টাফ ডাক্তারের স্লিপ দেখেন। আপনি অনুমোদন দিলেই আশেপাশের ডোনারদের সঙ্গে সঙ্গে জানানো হয়।"
      />
      <Suspense fallback={<LoadingCards rows={4} />}>
        <StaffView />
      </Suspense>
    </main>
  );
}
