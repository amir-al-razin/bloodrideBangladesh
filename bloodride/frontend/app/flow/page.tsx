import type { Metadata } from "next";
import FlowDiagram from "./flow-diagram";
import "./flow.css";

export const metadata: Metadata = {
  title: "How It Works · System Flow · BloodRide BD",
  description: "Single-page visual diagram of the entire BloodRide BD flow, actors, decisions, and safety nets.",
};

export default function FlowPage() {
  return <FlowDiagram />;
}
