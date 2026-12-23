import {
  PRESET_WALLETS,
  DEFAULT_POLICY,
  computeRiskReport,
  rankStrategies,
  scanPortfolio,
  type HedgeStrategy,
  type Policy,
  type Portfolio,
  type RiskReport,
} from "@hedgecopilot/core";

export interface Fixture {
  portfolio: Portfolio;
  risk: RiskReport;
  strategies: HedgeStrategy[];
}

export async function loadFixture(
  presetId: string,
  options: { policy?: Policy; hedgeRatio?: number; now?: Date } = {},
): Promise<Fixture> {
  const preset = PRESET_WALLETS.find((p) => p.id === presetId) ?? PRESET_WALLETS[0]!;
  const scan = await scanPortfolio(preset.address, { presetId: preset.id, mode: "mock" });
  const risk = computeRiskReport(scan.portfolio);
  const strategies = rankStrategies({
    portfolio: scan.portfolio,
    risk,
    policy: options.policy ?? DEFAULT_POLICY,
    hedgeRatio: options.hedgeRatio,
    now: options.now,
  });
  return { portfolio: scan.portfolio, risk, strategies };
}

export function strategyById(fixture: Fixture, id: string): HedgeStrategy {
  const found = fixture.strategies.find((s) => s.id === id);
  if (!found) throw new Error(`Strategy ${id} not found: ${fixture.strategies.map((s) => s.id).join(", ")}`);
  return found;
}
