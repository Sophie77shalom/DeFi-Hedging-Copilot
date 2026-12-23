import { Suspense } from "react";
import type { Metadata } from "next";
import { CopilotFlow } from "@/components/copilot-flow";

export const metadata: Metadata = {
  title: "Copilot — DeFi Hedging Copilot",
  description: "Scan, compare, simulate and sign a policy-bounded hedge in four steps.",
};

export default function CopilotPage() {
  return (
    <Suspense fallback={<div className="page shell"><div className="skeleton" style={{ height: 420 }} /></div>}>
      <CopilotFlow />
    </Suspense>
  );
}
