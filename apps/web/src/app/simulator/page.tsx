import type { Metadata } from "next";
import { SimulatorClient } from "@/components/simulator-client";

export const metadata: Metadata = {
  title: "Simulator — DeFi Hedging Copilot",
  description: "Credential-free payoff stress tester for DeFi LP portfolios.",
};

export default function SimulatorPage() {
  return <SimulatorClient />;
}
