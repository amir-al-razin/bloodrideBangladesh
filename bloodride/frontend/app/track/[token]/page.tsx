import { Suspense } from "react";
import LoadingCards from "@/components/loading";
import Board from "./board";

export default function TrackPage() {
  return (
    <Suspense
      fallback={
        <main className="container narrow">
          <LoadingCards rows={3} label={{ en: "Loading your request", bn: "আপনার আবেদন লোড হচ্ছে" }} />
        </main>
      }
    >
      <Board />
    </Suspense>
  );
}
