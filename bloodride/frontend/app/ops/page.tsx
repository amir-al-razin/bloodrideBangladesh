import { Suspense } from "react";
import OpsView from "./ops-view";

export const metadata = { title: "Ops desk · BloodRide BD" };

export default function OpsPage() {
  return (
    <main className="container">
      <p className="label">BloodRide team</p>
      <h1>Ops desk</h1>
      <p className="lead">Late approvals, trips with no rider, trips that stopped moving, unwell donors, and the five reports.</p>
      <Suspense fallback={<p className="muted">Loading…</p>}>
        <OpsView />
      </Suspense>
    </main>
  );
}
