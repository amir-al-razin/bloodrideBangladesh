import { Suspense } from "react";
import LoadingCards from "@/components/loading";
import AlertView from "./alert-view";

export default function AlertPage() {
  return (
    <main className="container narrow">
      <Suspense
        fallback={<LoadingCards rows={3} label={{ en: "Loading the request", bn: "অনুরোধটি লোড হচ্ছে" }} />}
      >
        <AlertView />
      </Suspense>
    </main>
  );
}
