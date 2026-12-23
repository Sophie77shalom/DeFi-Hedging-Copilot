import type {
  AssetSymbol,
  HedgeStrategy,
  PayoffCurve,
  PayoffPoint,
  PayoffSummary,
  Portfolio,
  RiskReport,
} from "./types";
import { BASE_VOL_PCT, priceOf } from "./constants";
import { computeRiskReport, valuePortfolio } from "./math/risk";
import { lpImpermanentLoss } from "./math/lp";

export interface PayoffOptions {
  portfolio: Portfolio;
  strategy?: HedgeStrategy | null;
  /** Symbol swept along the x-axis. Defaults to the dominant exposure. */
  marketSymbol?: AssetSymbol;
  /** Cross-asset shock applied to the other major for each point. */
  secondaryShockPct?: number;
  shocks?: number[];
  risk?: RiskReport;
}

export const DEFAULT_SHOCKS = Array.from({ length: 41 }, (_, i) => -40 + i * 2);

export function buildPayoffCurve(options: PayoffOptions): PayoffCurve {
  const { portfolio, strategy = null } = options;
  const risk = options.risk ?? computeRiskReport(portfolio);
  const marketSymbol = options.marketSymbol ?? dominantSymbol(portfolio, risk);
  const base = valuePortfolio(portfolio);
  const entry = strategy?.entryPriceUsd ?? priceOf(portfolio.prices, marketSymbol);
  const shocks = options.shocks ?? DEFAULT_SHOCKS;
  const secondary = options.secondaryShockPct ?? 0;

  const points: PayoffPoint[] = shocks.map((shock) => {
    const priceMap =
      marketSymbol === "BTC"
        ? { btc: shock, eth: secondary }
        : { eth: shock, btc: secondary };
    const valuation = valuePortfolio(portfolio, priceMap);
    const unhedged = valuation.equityUsd - base.equityUsd;
    const spot = priceOf(portfolio.prices, marketSymbol) * (1 + shock / 100);
    const hedgePnl = strategy ? hedgePnlAt(strategy, spot) : 0;

    let ilPct = 0;
    if (portfolio.lps.length > 0) {
      const relevant = portfolio.lps.filter((lp) =>
        marketSymbol === "BTC" ? lp.pair[0] === "BTC" : lp.pair[0] !== "BTC",
      );
      const pool = relevant.length > 0 ? relevant : portfolio.lps;
      ilPct =
        (pool.reduce((acc, lp) => acc + lpImpermanentLoss(lp, shock), 0) / Math.max(pool.length, 1)) * 100;
    }

    return {
      shockPct: shock,
      ethPriceUsd: priceOf(portfolio.prices, "ETH") * (marketSymbol === "ETH" ? 1 + shock / 100 : 1 + secondary / 100),
      btcPriceUsd: priceOf(portfolio.prices, "BTC") * (marketSymbol === "BTC" ? 1 + shock / 100 : 1 + secondary / 100),
      unhedgedUsd: round(unhedged, 2),
      hedgedUsd: round(unhedged + hedgePnl, 2),
      hedgePnlUsd: round(hedgePnl, 2),
      ilPct: round(ilPct, 3),
    };
  });

  const summary = summarize(points, base.equityUsd, strategy, entry);
  return { points, summary, baseEquityUsd: round(base.equityUsd, 2), hedged: Boolean(strategy) };
}

export function summarize(
  points: PayoffPoint[],
  baseEquityUsd: number,
  strategy: HedgeStrategy | null,
  entry: number,
): PayoffSummary {
  const denominator = Math.max(Math.abs(baseEquityUsd), 1);
  let worstUnhedged = Infinity;
  let worstHedged = Infinity;
  for (const p of points) {
    if (p.unhedgedUsd < worstUnhedged) worstUnhedged = p.unhedgedUsd;
    if (p.hedgedUsd < worstHedged) worstHedged = p.hedgedUsd;
  }
  const ddUnhedged = (worstUnhedged / denominator) * 100;
  const ddHedged = (worstHedged / denominator) * 100;
  const protection =
    worstUnhedged < 0 ? clamp(1 - Math.abs(worstHedged) / Math.abs(worstUnhedged), 0, 1) : 0;

  let breakeven: number | null = null;
  if (strategy && entry > 0) {
    const qty = strategy.notionalUsd / entry;
    if (strategy.kind === "perp-short") {
      breakeven = (strategy.costUsd / qty / entry) * 100;
    } else if (strategy.kind === "protective-put" && strategy.strikeUsd) {
      breakeven = ((strategy.strikeUsd - strategy.costUsd / qty) / entry - 1) * 100;
    } else if (strategy.kind === "put-collar" && strategy.strikeUsd) {
      breakeven = ((strategy.strikeUsd - strategy.costUsd / qty) / entry - 1) * 100;
    }
  }

  return {
    maxDrawdownUnhedgedPct: round(ddUnhedged, 2),
    maxDrawdownHedgedPct: round(ddHedged, 2),
    hedgeCostUsd: round(strategy?.costUsd ?? 0, 2),
    breakevenShockPct: breakeven === null ? null : round(breakeven, 2),
    protectionRatio: round(protection, 3),
    worstCaseHedgedUsd: round(worstHedged, 2),
    worstCaseUnhedgedUsd: round(worstUnhedged, 2),
  };
}

export function hedgePnlAt(strategy: HedgeStrategy, spot: number): number {
  const qty = strategy.notionalUsd / Math.max(strategy.entryPriceUsd, 1e-9);
  const slip = strategy.notionalUsd * (strategy.slippageBps / 10_000);
  if (strategy.kind === "perp-short") {
    return qty * (strategy.entryPriceUsd - spot) - strategy.costUsd;
  }
  const putIntrinsic = strategy.strikeUsd ? qty * Math.max(strategy.strikeUsd - spot, 0) : 0;
  if (strategy.kind === "protective-put") {
    return putIntrinsic - strategy.premiumUsd - slip;
  }
  const callIntrinsic = strategy.callStrikeUsd ? qty * Math.max(spot - strategy.callStrikeUsd, 0) : 0;
  return putIntrinsic - callIntrinsic - strategy.premiumUsd - slip;
}

/** Volatility assumption used by option pricing for a symbol. */
export function volForSymbol(symbol: AssetSymbol): number {
  return BASE_VOL_PCT[symbol] ?? 60;
}

function dominantSymbol(portfolio: Portfolio, risk: RiskReport): AssetSymbol {
  const top = risk.deltaByAsset.find((e) => e.symbol === "BTC" && e.netDeltaUsd > 0);
  const ethish = risk.deltaByAsset
    .filter((e) => e.symbol === "ETH" || e.symbol === "wstETH")
    .reduce((acc, e) => acc + e.netDeltaUsd, 0);
  if (top && top.netDeltaUsd > ethish) return "BTC";
  return risk.deltaByAsset[0]?.symbol ?? "ETH";
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}

function round(v: number, dp: number): number {
  const f = 10 ** dp;
  return Math.round(v * f) / f;
}
