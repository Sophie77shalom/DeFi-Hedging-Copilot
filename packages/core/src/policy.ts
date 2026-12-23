import type { HedgeOrder, HedgeStrategy, Policy, PolicyCheck, PolicyVerdict, RiskReport, Venue } from "./types";

export const DEFAULT_POLICY: Policy = {
  maxLeverage: 3,
  maxDeltaHedgeRatio: 1,
  maxSlippageBps: 50,
  maxNotionalUsd: 1_000_000,
  minExpiryDays: 7,
  maxExpiryDays: 90,
  allowedVenues: ["hyperliquid-testnet", "gmx-v2-testnet", "derive-testnet"],
  requireStopLoss: true,
  maxOpenPositions: 5,
  allowedTargets: [],
};

export const VENUE_LABELS: Record<Venue, string> = {
  "hyperliquid-testnet": "Hyperliquid",
  "gmx-v2-testnet": "GMX v2",
  "derive-testnet": "Derive",
};

export function mergePolicy(partial: Partial<Policy> | undefined | null): Policy {
  if (!partial) return { ...DEFAULT_POLICY, allowedVenues: [...DEFAULT_POLICY.allowedVenues] };
  return {
    ...DEFAULT_POLICY,
    ...partial,
    allowedVenues: partial.allowedVenues?.length ? [...partial.allowedVenues] : [...DEFAULT_POLICY.allowedVenues],
    allowedTargets: partial.allowedTargets ? [...partial.allowedTargets] : [],
  };
}
  
export interface PolicyContext {
  risk: RiskReport;
  policy: Policy;
  /** Router/venue contract that will receive the order. */
  target?: string;
  openPositionsCount?: number;
  now?: Date;
}

/**
 * Deterministic pre-execution firewall. Every blocker must pass before calldata
 * leaves the server; warnings are surfaced to the user but do not block.
 */
export function validateHedge(strategy: HedgeStrategy, ctx: PolicyContext): PolicyVerdict {
  const { risk, policy } = ctx;
  const now = ctx.now ?? new Date();
  const checks: PolicyCheck[] = [];
  const add = (
    id: string,
    label: string,
    passed: boolean, 
    detail: string,
    severity: "blocker" | "warning" = "blocker",
  ) => checks.push({ id, label, passed, detail, severity });

  const marketExposure = Math.abs(
    risk.deltaByAsset
      .filter((e) => mapStrategyMarketToSymbol(strategy.market) === e.symbol || e.symbol === mapStrategyMarketToSymbol(strategy.market))
      .reduce((acc, e) => acc + e.netDeltaUsd, 0),
  );
  const deltaBase = marketExposure > 0 ? marketExposure : Math.abs(risk.netDeltaUsd);
  const maxNotionalFromDelta = deltaBase * policy.maxDeltaHedgeRatio;

  add(
    "venue-allowlist",
    "Venue allowlist",
    policy.allowedVenues.includes(strategy.venue),
    `${VENUE_LABELS[strategy.venue]} ${policy.allowedVenues.includes(strategy.venue) ? "is" : "is not"} an approved execution venue.`,
  );

  add(
    "notional-positive",
    "Positive hedge notional",
    Number.isFinite(strategy.notionalUsd) && strategy.notionalUsd > 0,
    `Notional ${formatUsd(strategy.notionalUsd)} must be greater than zero.`,
  );

  add(
    "delta-cap",
    "Delta hedge ratio cap",
    strategy.notionalUsd <= maxNotionalFromDelta + 1,
    `Hedge ${formatUsd(strategy.notionalUsd)} must stay within ${(policy.maxDeltaHedgeRatio * 100).toFixed(0)}% of ${formatUsd(deltaBase)} underlying delta (${formatUsd(maxNotionalFromDelta)}).`,
  );

  add(
    "leverage-cap",
    "Leverage ceiling",
    strategy.leverage >= 1 && strategy.leverage <= policy.maxLeverage,
    `${strategy.leverage.toFixed(2)}x effective leverage vs. policy max ${policy.maxLeverage.toFixed(2)}x.`,
  );

  add(
    "notional-cap",
    "Absolute notion  al cap",
    strategy.notionalUsd <= policy.maxNotionalUsd,
    `${formatUsd(strategy.notionalUsd)} notional vs. ${formatUsd(policy.maxNotionalUsd)} cap.`,
  );

  add(
    "slippage-cap",
    "Slippage ceiling",
    strategy.slippageBps >= 0 && strategy.slippageBps <= policy.maxSlippageBps,
    `${strategy.slippageBps} bps tolerance vs. ${policy.maxSlippageBps} bps max.`,
  );

  const expiryMs = Date.parse(strategy.expiry);
  const expiryDays = Number.isFinite(expiryMs) ? (expiryMs - now.getTime()) / 86_400_000 : -1;
  add(
    "expiry-window",
    "Mandatory expiry window",
    expiryDays >= policy.minExpiryDays && expiryDays <= policy.maxExpiryDays,
    `Expiry in ${expiryDays.toFixed(1)} days must sit inside ${policy.minExpiryDays}-${policy.maxExpiryDays} days.`,
  );

  const hasStop = Number.isFinite(strategy.stopLossUsd) && strategy.stopLossUsd > 0;
  const stopAboveEntry = strategy.kind !== "perp-short" || strategy.stopLossUsd > strategy.entryPriceUsd;
  add(
    "stop-loss",
    "Stop-loss / max-loss defined",
    policy.requireStopLoss ? hasStop && stopAboveEntry : true,
    hasStop
      ? `Stop configured at ${formatUsd(strategy.stopLossUsd)} (entry ${formatUsd(strategy.entryPriceUsd)}).`
      : "No stop-loss parameter present.",
  );

  add(
    "margin-coverage",
    "Margin coverage",
    strategy.marginUsd <= Math.max(risk.totalEquityUsd, 0),
    `Required margin ${formatUsd(strategy.marginUsd)} vs. equity ${formatUsd(risk.totalEquityUsd)}.`,
  );

  const openCount = ctx.openPositionsCount ?? 0;
  add(
    "position-count",
    "Concurrent position limit",
    openCount < policy.maxOpenPositions,
    `${openCount} active hedge(s) vs. limit ${policy.maxOpenPositions}.`,
  );

  if (policy.allowedTargets.length > 0) {
    add(
      "target-allowlist",
      "Router target allowlist",
      ctx.target ? policy.allowedTargets.includes(ctx.target as `0x${string}`) : false,
      ctx.target
        ? `${ctx.target} ${policy.allowedTargets.includes(ctx.target as `0x${string}`) ? "is" : "is not"} in the pinned target list.`
        : "No target contract supplied for verification.",
    );
  }

  const blockers = checks.filter((c) => !c.passed && c.severity === "blocker");
  return {
    ok: blockers.length === 0,
    checks,
    violations: blockers.map((c) => c.id),
    evaluatedAt: now.toISOString(),
  };
}

export function mapStrategyMarketToSymbol(market: string): string {
  const base = market.split("-")[0] ?? market;
  return base === "ETH" ? "ETH" : base;
}

export function hedgeOrderWithinCaps(order: Pick<HedgeOrder, "notionalUsd" | "leverageBps" | "slippageBps">, policy: Policy, deltaUsd: number): boolean {
  return (
    order.notionalUsd > 0 &&
    order.notionalUsd <= policy.maxNotionalUsd &&
    order.notionalUsd <= Math.abs(deltaUsd) * policy.maxDeltaHedgeRatio + 1 &&
    order.leverageBps / 10_000 <= policy.maxLeverage &&
    order.slippageBps <= policy.maxSlippageBps
  );
}

function formatUsd(value: number): string {
  if (!Number.isFinite(value)) return "$0";
  return `$${Math.round(value).toLocaleString("en-US")}`;
}
