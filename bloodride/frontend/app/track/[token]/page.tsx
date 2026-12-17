import { Suspense } from "react";
import Bilingual from "@/components/bilingual";
import Board from "./board";

export default function TrackPage() {
  return (
    <Suspense
      fallback={
        <main className="container narrow">
          <Bilingual as="p" className="muted" en="Loading your request..." bn="আপনার আবেদন লোড হচ্ছে..." />
        </main>
      }
    >
      <Board />
    </Suspense>
  );
}
