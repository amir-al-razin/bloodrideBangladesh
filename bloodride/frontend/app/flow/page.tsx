import type { Metadata } from "next";
import FlowDiagram from "./flow-diagram";
import "./flow.css";

export const metadata: Metadata = {
  title: "How BloodRide BD works - Architecture & Safety Flow",
  description:
    "Interactive 8-stage architecture explorer for BloodRide BD: scenarios, actor lenses, shelf-first dispatch, geofenced donor codes, and PostgreSQL safety rules.",
};

export default function FlowPage() {
  return <FlowDiagram />;
}
