import type { Metadata } from "next";
import { DEFAULT_POLICY, PRESET_WALLETS } from "@hedgecopilot/core";
import { PolicyEditor } from "@/components/policy-editor";
import { getPolicy, storageMode } from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Policy — DeFi Hedging Copilot",
  description: "Deterministic guardrails, venue allowlists and a live policy firewall tester.",
};

export default async function PolicyPage() {
  const policy = await getPolicy();
  const presets = PRESET_WALLETS.map((preset) => ({
    id: preset.id,
    label: preset.label,
    address: preset.address as string,
  }));

  return (
    <div className="page shell">
      <div className="page-head">
        <div>
          <span className="eyebrow">
            <span className="dot dot-mint" /> Guardrails
          </span>
          <h1 className="page-title">Policy firewall</h1>
          <p className="page-lead">
            The copilot can only stage orders that clear every deterministic check below. Tune the caps, test the draft
            against a live scan, then save — enforcement happens server-side on the next build.
          </p>
        </div>
        <div className="row wrap">
          <span className="badge badge-amber">Server enforced</span>
          <span className="badge badge-cyan">LLM cannot widen caps</span>
        </div>
      </div>

      <PolicyEditor
        initial={policy}
        defaults={DEFAULT_POLICY}
        presets={presets}
        storage={storageMode()}
      />
    </div>
  );
}
