import { Suspense } from "react";
import LeaderView from "./leader-view";

export const metadata = { title: "Circle leader · BloodRide BD" };

export default function LeaderPage() {
  return (
    <main className="container narrow">
      <p className="label">For circle leaders</p>
      <h1>Your circle</h1>
      <p className="lead">You vouch for the people in your circle, and you see who is available. You never see anyone&apos;s health.</p>
      <Suspense fallback={<p className="muted">Loading…</p>}>
        <LeaderView />
      </Suspense>
    </main>
  );
}
