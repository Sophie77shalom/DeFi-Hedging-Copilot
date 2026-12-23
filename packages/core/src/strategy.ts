import type { AssetSymbol, HedgeLeg, HedgeStrategy, Policy, Portfolio, RiskReport, StrategyKind, Venue } from "./types";
import { BASE_VOL_PCT, MARKET_BY_SYMBOL, isVolatile, priceOf } from "./constants";
import { blackScholesPrice } from "./math/options";

export interface StrategyInput {
  portfolio: Portfolio;
  risk: RiskReport;
  policy: Policy;
  marketSymbol?: AssetSymbol;
  horizonDays?: number;
  volPct?: number;
  hedgeRatio?: number;
  now?: Date;
}

interface VenuePlan {
  kind: StrategyKind;
  venue: Venue;
  leverage: number;
  slippageBps: number;
  complexity: HedgeStrategy["complexity"];
  fundingAprPct: number;
}

const PLANS: VenuePlan[] = [
  {
    kind: "perp-short",
    venue: "hyperliquid-testnet",
    leverage: 2,
    slippageBps: 8,
    complexity: "low",
    fundingAprPct: 8.4,
  },
  {
    kind: "perp-short",
    venue: "gmx-v2-testnet",
    leverage: 1.5,
    slippageBps: 15,
    complexity: "medium",
    fundingAprPct: 10.9,
  },
  {
    kind: "put-collar",
    venue: "derive-testnet",
    leverage: 1,
    slippageBps: 20,
    complexity: "medium",
    fundingAprPct: 0,
  },
  {
    kind: "protective-put",
    venue: "derive-testnet",
    leverage: 1,
    slippageBps: 20,
    complexity: "high",
    fundingAprPct: 0,
  },
];

function marketExposureFor(risk: RiskReport, symbol: AssetSymbol): number {
  const symbols = symbol === "ETH" ? new Set(["ETH", "wstETH"]) : new Set([symbol]);
  return risk.deltaByAsset
    .filter((e) => symbols.has(e.symbol))
    .reduce((acc, e) => acc + Math.max(e.netDeltaUsd, 0), 0);
}

function pickMarket(risk: RiskReport, requested?: AssetSymbol): AssetSymbol {
  if (requested && isVolatile(requested)) return requested;
  const top = risk.deltaByAsset.find((e) => isVolatile(e.symbol) && e.netDeltaUsd > 0);
  return top?.symbol ?? "ETH";
}

export function hedgeNotionalFor(input: StrategyInput, marketSymbol: AssetSymbol): number {
  const { risk, policy } = input;
  const exposure = marketExposureFor(risk, marketSymbol);
  const requested = input.hedgeRatio ?? 1;
  const ratioCap = Math.min(Math.max(requested, 0), policy.maxDeltaHedgeRatio);
  const fromDelta = exposure * ratioCap;
  return Math.max(0, Math.min(fromDelta, policy.maxNotionalUsd, exposure));
}

export function rankStrategies(input: StrategyInput): HedgeStrategy[] {
  const marketSymbol = pickMarket(input.risk, input.marketSymbol);
  const entry = priceOf(input.portfolio.prices, marketSymbol);
  const notional = hedgeNotionalFor(input, marketSymbol);
  if (!(entry > 0) || !(notional > 0)) return [];

  const horizonDays = clamp(input.horizonDays ?? 30, 7, 90);
  const volPct = input.volPct ?? BASE_VOL_PCT[marketSymbol] ?? 60;
  const years = horizonDays / 365;
  const now = input.now ?? new Date();
  const expiry = new Date(now.getTime() + horizonDays * 86_400_000).toISOString();
  const market = MARKET_BY_SYMBOL[marketSymbol] ?? `${marketSymbol}-PERP`;
  const priceRisk = Math.abs(input.risk.netDeltaUsd) / Math.max(input.risk.totalEquityUsd, 1);

  const strategies: HedgeStrategy[] = [];

  for (const plan of PLANS) {
    const leverage = Math.min(plan.leverage, input.policy.maxLeverage);
    const slippageBps = Math.min(plan.slippageBps, input.policy.maxSlippageBps);
    const slipCost = notional * (slippageBps / 10_000) * 2;
    const fundingCost = notional * (plan.fundingAprPct / 100) * years;

    if (plan.kind === "perp-short") {
      const stopDistance = clamp(1.25 * (volPct / 100) * Math.sqrt(years), 0.08, 0.2);
      const stopLoss = round(entry * (1 + stopDistance), 2);
      const costUsd = fundingCost + slipCost;
      const costBps = (costUsd / notional) * 10_000;
      const riskReduction = 100;
      const score = clamp(
        98 - costBps * 0.02 - (plan.complexity === "medium" ? 3 : 0) + Math.min(priceRisk * 4, 4),
        0,
        100,
      );
      strategies.push({
        id: `${plan.venue}-${plan.kind}`,
        kind: plan.kind,
        venue: plan.venue,
        venueLabel: plan.venue === "hyperliquid-testnet" ? "Hyperliquid" : "GMX v2",
        market,
        side: "short",
        notionalUsd: round(notional, 2),
        leverage,
        marginUsd: round(notional / leverage, 2),
        slippageBps,
        entryPriceUsd: entry,
        stopLossUsd: stopLoss,
        expiry,
        horizonDays,
        premiumUsd: 0,
        costUsd: round(costUsd, 2),
        costBps: round(costBps, 1),
        maxLossUsd: round(notional * stopDistance + costUsd, 2),
        riskReductionPct: riskReduction,
        estFundingAprPct: plan.fundingAprPct,
        score: round(score, 1),
        complexity: plan.complexity,
        legs: [
          {
            action: "sell",
            instrument: "perp",
            market,
            sizeUsd: round(notional, 2),
          },
        ],
        rationale: `Short ${market} for ${formatUsd(notional)} at ${leverage.toFixed(1)}x. Funding drag ≈ ${formatUsd(fundingCost)} over ${horizonDays}d; stop at ${formatUsd(stopLoss)} caps the loss near ${formatUsd(notional * stopDistance)}.`,
      });
      continue;
    }

    if (plan.kind === "protective-put") {
      const strike = round(entry * 0.9, 2);
      const premiumPerUnit = blackScholesPrice("put", entry, strike, years, volPct);
      const qty = notional / entry;
      const premiumUsd = premiumPerUnit * qty;
      const costUsd = premiumUsd + notional * (slippageBps / 10_000);
      const costBps = (costUsd / notional) * 10_000;
      const riskReduction = Math.max(60, 100 - (1 - strike / entry) * 100 - 8);
      const score = clamp(85 - costBps * 0.02 + Math.min(priceRisk * 4, 4) - 2, 0, 100);
      strategies.push({
        id: `${plan.venue}-${plan.kind}`,
        kind: plan.kind,
        venue: plan.venue,
        venueLabel: "Derive",
        market: `${marketSymbol}-OPT`,
        side: "long-protection",
        notionalUsd: round(notional, 2),
        leverage: 1,
        marginUsd: round(costUsd, 2),
        slippageBps,
        entryPriceUsd: entry,
        stopLossUsd: strike,
        expiry,
        horizonDays,
        strikeUsd: strike,
        premiumUsd: round(premiumUsd, 2),
        costUsd: round(costUsd, 2),
        costBps: round(costBps, 1),
        maxLossUsd: round(costUsd, 2),
        riskReductionPct: round(riskReduction, 1),
        estFundingAprPct: 0,
        score: round(score, 1),
        complexity: plan.complexity,
        legs: [
          {
            action: "buy",
            instrument: "put",
            market: `${marketSymbol}-${formatCompact(strike)}-P`,
            sizeUsd: round(notional, 2),
            strikeUsd: strike,
            premiumUsd: round(premiumUsd, 2),
          },
        ],
        rationale: `Buy ${formatUsd(strike)} puts (10% OTM) on ${notional.toFixed(0)} USD notional. Premium ${formatUsd(premiumUsd)} (${((premiumUsd / notional) * 100).toFixed(2)}% of notional) defines the maximum loss; no liquidation or funding risk.`,
      });
      continue;
    }

    const putStrike = round(entry * 0.95, 2);
    const callStrike = round(entry * 1.12, 2);
    const qty = notional / entry;
    const putPremium = blackScholesPrice("put", entry, putStrike, years, volPct) * qty;
    const callPremium = blackScholesPrice("call", entry, callStrike, years, volPct) * qty;
    const netPremium = putPremium - callPremium;
    const costUsd = Math.max(netPremium, 0) + notional * (slippageBps / 10_000);
    const creditBps = netPremium < 0 ? (-netPremium / notional) * 10_000 : 0;
    const costBps = (costUsd / notional) * 10_000;
    const riskReduction = 96;
    const score = clamp(92 - costBps * 0.02 - 8 + Math.min(priceRisk * 4, 4), 0, 100);
    const legs: HedgeLeg[] = [
      {
        action: "buy",
        instrument: "put",
        market: `${marketSymbol}-${formatCompact(putStrike)}-P`,
        sizeUsd: round(notional, 2),
        strikeUsd: putStrike,
        premiumUsd: round(putPremium, 2),
      },
      {
        action: "sell",
        instrument: "call",
        market: `${marketSymbol}-${formatCompact(callStrike)}-C`,
        sizeUsd: round(notional, 2),
        strikeUsd: callStrike,
        premiumUsd: round(callPremium, 2),
      },
    ];
    strategies.push({
      id: `${plan.venue}-${plan.kind}`,
      kind: plan.kind,
      venue: plan.venue,
      venueLabel: "Derive",
      market: `${marketSymbol}-COLLAR`,
      side: "long-protection",
      notionalUsd: round(notional, 2),
      leverage: 1,
      marginUsd: round(costUsd, 2),
      slippageBps,
      entryPriceUsd: entry,
      stopLossUsd: putStrike,
      expiry,
      horizonDays,
      strikeUsd: putStrike,
      callStrikeUsd: callStrike,
      premiumUsd: round(netPremium, 2),
      costUsd: round(costUsd, 2),
      costBps: round(costBps, 1),
      maxLossUsd: round(costUsd + 1, 2),
      riskReductionPct: riskReduction,
      estFundingAprPct: 0,
      score: round(score, 1),
      complexity: plan.complexity,
      legs,
      rationale: `Zero-cost-style collar: buy ${formatUsd(putStrike)} puts, sell ${formatUsd(callStrike)} calls. ${netPremium >= 0 ? `Net debit ${formatUsd(netPremium)}` : `Net credit ${formatUsd(-netPremium)}`}, downside floor at ${((putStrike / entry - 1) * 100).toFixed(1)}%, upside capped at +${((callStrike / entry - 1) * 100).toFixed(0)}%.`,
    });
  }

  return strategies.sort((a, b) => b.score - a.score);
}

export function getStrategyById(strategies: HedgeStrategy[], id: string): HedgeStrategy | undefined {
  return strategies.find((s) => s.id === id);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}

function round(v: number, dp: number): number {
  const f = 10 ** dp;
  return Math.round(v * f) / f;
}

function formatUsd(v: number): string {
  return `$${Math.round(v).toLocaleString("en-US")}`;
}

function formatCompact(v: number): string {
  return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(v < 10 ? 2 : 0);
}
