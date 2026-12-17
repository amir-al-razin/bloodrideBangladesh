import { Suspense } from "react";
import Bilingual from "@/components/bilingual";
import LoadingCards from "@/components/loading";
import AdminView from "./admin-view";

export const metadata = { title: "Admin · BloodRide BD" };

export default function AdminPage() {
  return (
    <main className="container">
      <Bilingual as="h1" en="Admin" bn="অ্যাডমিন" />
      <Bilingual
        as="p"
        className="lead"
        en="BloodRide team view across hospitals, staff logins, and blocked numbers."
        bn="হাসপাতাল, স্টাফ লগইন আর ব্লক করা নম্বর নিয়ে BloodRide টিমের সার্বিক দৃশ্য।"
      />
      <Suspense fallback={<LoadingCards rows={4} />}>
        <AdminView />
      </Suspense>
    </main>
  );
}
