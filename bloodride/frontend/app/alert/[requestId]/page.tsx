import { Suspense } from "react";
import Bilingual from "@/components/bilingual";
import AlertView from "./alert-view";

export default function AlertPage() {
  return (
    <main className="container narrow">
      <Suspense
        fallback={<Bilingual as="p" className="muted" en="Loading the request..." bn="অনুরোধটি লোড হচ্ছে..." />}
      >
        <AlertView />
      </Suspense>
    </main>
  );
}
