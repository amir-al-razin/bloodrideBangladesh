import { Suspense } from "react";
import Bilingual from "@/components/bilingual";
import LoadingCards from "@/components/loading";
import OpsView from "./ops-view";

export const metadata = { title: "Ops desk · BloodRide BD" };

export default function OpsPage() {
  return (
    <main className="container">
      <Bilingual as="h1" en="Ops desk" bn="অপস ডেস্ক" />
      <Bilingual
        as="p"
        className="lead"
        en="BloodRide team console for late approvals, trips with no rider, trips that stopped moving, unwell donors, and the five reports."
        bn="BloodRide টিমের কনসোল: দেরি হওয়া অনুমোদন, রাইডারহীন ট্রিপ, আটকে যাওয়া ট্রিপ, শরীর খারাপ ডোনার আর পাঁচটি রিপোর্ট।"
      />
      <Suspense fallback={<LoadingCards rows={4} />}>
        <OpsView />
      </Suspense>
    </main>
  );
}
