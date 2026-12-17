"use client";

import { Suspense } from "react";
import { useLang } from "@/lib/i18n";
import LoadingCards from "@/components/loading";
import HospitalList from "./hospital-list";

export default function PostersPage() {
  const { tx } = useLang();
  return (
    <main className="container narrow">
      <h1>{tx("Hospital QR posters", "হাসপাতালের QR পোস্টার")}</h1>
      <p className="lead">
        {tx(
          "Print one A4 poster for United Medical College Hospital (UMCH) and each partner blood bank ward. Scanning the QR code opens the request form with that hospital pre-selected.",
          "ইউনাইটেড মেডিকেল কলেজ হাসপাতাল (UMCH) ও প্রতিটি সহযোগী ব্লাড ব্যাংক ওয়ার্ডের জন্য একটি A4 পোস্টার প্রিন্ট করুন। QR কোড স্ক্যান করলেই ওই হাসপাতাল বাছা অবস্থায় আবেদনের ফর্ম খুলবে।",
        )}
      </p>
      <Suspense fallback={<LoadingCards rows={3} label={{ en: "Loading hospitals", bn: "হাসপাতাল লোড হচ্ছে" }} />}>
        <HospitalList />
      </Suspense>
    </main>
  );
}
