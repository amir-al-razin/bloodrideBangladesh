import { Suspense } from "react";
import Bilingual from "@/components/bilingual";
import LoadingCards from "@/components/loading";
import LeaderView from "./leader-view";

export const metadata = { title: "Circle leader · BloodRide BD" };

export default function LeaderPage() {
  return (
    <main className="container narrow">
      <Bilingual as="h1" en="Your circle" bn="আপনার সার্কেল" />
      <Bilingual
        as="p"
        className="lead"
        en="For circle leaders: you vouch for the people in your circle, and you see who is available. You never see anyone's health."
        bn="সার্কেল লিডারদের জন্য: আপনি আপনার সার্কেলের সদস্যদের জামিন হন এবং কে প্রস্তুত তা দেখেন। কারও স্বাস্থ্য তথ্য কখনো দেখেন না।"
      />
      <Suspense fallback={<LoadingCards rows={3} />}>
        <LeaderView />
      </Suspense>
    </main>
  );
}
