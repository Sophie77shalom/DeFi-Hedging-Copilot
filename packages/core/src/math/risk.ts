import type {
  AssetExposure,
  AssetSymbol,
  LpPosition,
  Portfolio,
  PositionBreakdown,
  RiskLabel,
  RiskReport,
  ShockScenario,
} from "../types";
import { isVolatile, priceOf } from "../constants";
import { currentAmounts, lpDeltaUsd, lpImpermanentLoss, lpValueUsd, rangeStatus } from "./lp";

const SHOCK_GRID = [-40, -30, -20, -10, 0, 10, 20, 30, 40];

function emptyExposure(symbol: AssetSymbol): AssetExposure {
  return { symbol, spotUsd: 0, lpUsd: 0, debtUsd: 0, netDeltaUsd: 0 };
}

function riskLabelFor(score: number): RiskLabel {
  if (score < 25) return "low";
  if (score < 50) return "moderate";
  if (score < 75) return "elevated";
  return "critical";
}

/** Applies a shock to a symbol, keeping correlated majors aligned. */
export function shockedPrice(
  basePrice: number,
  symbol: AssetSymbol,
  shocks: { eth?: number; btc?: number } = {},
): number {
  if (symbol === "ETH" || symbol === "wstETH") return basePrice * (1 + (shocks.eth ?? 0) / 100);
  if (symbol === "BTC") return basePrice * (1 + (shocks.btc ?? 0) / 100);
  return basePrice;
}

export interface PortfolioValuation {
  assetsUsd: number;
  debtUsd: number;
  equityUsd: number;
  lpUsd: number;
  spotUsd: number;
}

export function valuePortfolio(
  portfolio: Portfolio,
  shocks: { eth?: number; btc?: number } = {},
): PortfolioValuation {
  let spotUsd = 0;
  let lpUsd = 0;
  let debtUsd = 0;
  for (const holding of portfolio.holdings) {
    const p = shockedPrice(holding.priceUsd || priceOf(portfolio.prices, holding.symbol), holding.symbol, shocks);
    spotUsd += holding.amount * p;
  }
  for (const lent of portfolio.lending) {
    const p = shockedPrice(lent.collateralPriceUsd, lent.collateralSymbol, shocks);
    spotUsd += lent.collateralAmount * p;
    debtUsd += lent.debtAmount;
  }
  for (const lp of portfolio.lps) {
    const shock = lp.pair[0] === "BTC" ? (shocks.btc ?? 0) : (shocks.eth ?? 0);
    lpUsd += lpValueUsd(lp, shock);
  }
  const equity = spotUsd + lpUsd - debtUsd;
  return { assetsUsd: spotUsd + lpUsd, debtUsd, equityUsd: equity, lpUsd, spotUsd };
}

export function computeRiskReport(portfolio: Portfolio): RiskReport {
  const now = new Date();
  const base = valuePortfolio(portfolio);
  const exposures = new Map<AssetSymbol, AssetExposure>();
  const ensure = (symbol: AssetSymbol) => {
    let e = exposures.get(symbol);
    if (!e) {
      e = emptyExposure(symbol);
      exposures.set(symbol, e);
    }
    return e;
  };

  const positions: PositionBreakdown[] = [];

  for (const holding of portfolio.holdings) {
    const price = holding.priceUsd || priceOf(portfolio.prices, holding.symbol);
    const value = holding.amount * price;
    const e = ensure(holding.symbol);
    e.spotUsd += value;
    if (isVolatile(holding.symbol)) e.netDeltaUsd += value;
    positions.push({
      id: `spot-${holding.symbol}-${holding.location}`,
      label: `${holding.amount.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${holding.symbol}`,
      kind: "spot",
      valueUsd: value,
      deltaUsd: isVolatile(holding.symbol) ? value : 0,
      detail: holding.location,
    });
  }

  for (const lent of portfolio.lending) {
    const collValue = lent.collateralAmount * lent.collateralPriceUsd;
    const e = ensure(lent.collateralSymbol);
    e.spotUsd += collValue;
    e.debtUsd += lent.debtAmount;
    if (isVolatile(lent.collateralSymbol)) e.netDeltaUsd += collValue;
    if (isVolatile(lent.debtSymbol)) e.netDeltaUsd -= lent.debtAmount;
    positions.push({
      id: lent.id,
      label: `${lent.collateralSymbol} collateral / ${lent.debtSymbol} debt`,
      kind: "lending",
      valueUsd: collValue - lent.debtAmount,
      deltaUsd: collValue,
      detail: `${lent.protocol} · HF ${(lent.debtAmount > 0 ? (collValue * lent.liquidationThresholdBps) / 10000 / lent.debtAmount : 99).toFixed(2)}`,
    });
  }

  let il30 = 0;
  let lpDown30 = 0;
  let lpBaseValue = 0;

  for (const lp of portfolio.lps) {
    const amounts = currentAmounts(lp);
    const value = lpValueUsd(lp, 0);
    lpBaseValue += value;
    const delta = lpDeltaUsd(lp);
    positions.push({
      id: lp.id,
      label: `${lp.pair[0]}/${lp.pair[1]} ${(lp.feeTierBps / 100).toFixed(2)}%`,
      kind: "lp",
      valueUsd: value,
      deltaUsd: delta,
      detail: `${lp.protocol} · ${rangeStatus(lp)} · ${amounts.amount0.toFixed(3)} ${lp.pair[0]}`,
    });
    const e0 = ensure(lp.pair[0]);
    e0.lpUsd += value;
    e0.netDeltaUsd += delta;
    if (isVolatile(lp.pair[1])) {
      const e1 = ensure(lp.pair[1]);
      const legValue = amounts.amount1 * lp.price1Usd;
      e1.lpUsd += legValue;
      e1.netDeltaUsd += legValue;
    }
    for (const shock of [-30, -20, -10, 10, 20, 30]) {
      const il = lpImpermanentLoss(lp, shock);
      if (il < il30) il30 = il;
    }
    if (value > 0) {
      lpDown30 += (lpValueUsd(lp, -30) - value) / value;
    }
  }
  if (portfolio.lps.length > 0) {
    lpDown30 = (lpDown30 / portfolio.lps.length) * 100;
  }

  const deltaByAsset = [...exposures.values()].sort(
    (a, b) => Math.abs(b.netDeltaUsd) - Math.abs(a.netDeltaUsd),
  );
  const netDeltaUsd = deltaByAsset.reduce((acc, e) => acc + e.netDeltaUsd, 0);
  const grossExposureUsd = deltaByAsset.reduce((acc, e) => acc + Math.abs(e.netDeltaUsd), 0);
  const equity = base.equityUsd;

  const scenarios: ShockScenario[] = SHOCK_GRID.map((shock) => {
    const valuation = valuePortfolio(portfolio, { eth: shock, btc: shock });
    const pnl = valuation.equityUsd - equity;
    return {
      shockPct: shock,
      portfolioValueUsd: valuation.equityUsd,
      pnlUsd: pnl,
      pnlPct: equity !== 0 ? (pnl / Math.abs(equity)) * 100 : 0,
    };
  });

  let weightedCollateral = 0;
  let debt = 0;
  for (const lent of portfolio.lending) {
    weightedCollateral += lent.collateralAmount * lent.collateralPriceUsd * (lent.liquidationThresholdBps / 10000);
    debt += lent.debtAmount;
  }
  const healthFactor = debt > 0 ? weightedCollateral / debt : null;
  const liquidationBufferPct =
    debt > 0 && weightedCollateral > 0 ? ((weightedCollateral - debt) / weightedCollateral) * 100 : null;

  let largestPosition = 0;
  for (const p of positions) largestPosition = Math.max(largestPosition, Math.abs(p.valueUsd));
  const concentrationPct = base.assetsUsd > 0 ? (largestPosition / base.assetsUsd) * 100 : 0;

  const directionalRatio = equity > 0 ? netDeltaUsd / equity : 0;
  const deltaPenalty = Math.min(Math.abs(directionalRatio) / 1.2, 1) * 45;
  const ilPenalty = Math.min(Math.abs(il30) * 150, 25);
  const hfPenalty = healthFactor === null ? 0 : Math.min(Math.max((1.6 - healthFactor) / 1.1, 0), 1) * 20;
  const concentrationPenalty = Math.min(Math.max((concentrationPct / 100 - 0.4) / 0.6, 0), 1) * 10;
  const riskScore = Math.round(Math.min(Math.max(deltaPenalty + ilPenalty + hfPenalty + concentrationPenalty, 0), 100));

  const hedgeRatioRecommended = Math.min(Math.max(Math.abs(directionalRatio), 0), 1);

  const notes: string[] = [];
  if (netDeltaUsd > 0 && directionalRatio > 0.25) {
    notes.push(
      `Net long ${Math.round(netDeltaUsd).toLocaleString()} USD (${(directionalRatio * 100).toFixed(1)}% of equity). A beta-1 short would neutralize directional exposure.`,
    );
  }
  if (healthFactor !== null && healthFactor < 1.5) {
    notes.push(`Lending health factor ${healthFactor.toFixed(2)} is below 1.50. A 20% drawdown can trigger liquidation.`);
  }
  if (il30 < -0.03) {
    notes.push(`Concentrated liquidity loses ${Math.abs(il30 * 100).toFixed(1)}% versus HODL at a 30% move.`);
  }
  if (portfolio.lps.some((lp) => rangeStatus(lp) === "below")) {
    notes.push("At least one LP is fully below range and currently 100% in the volatile leg.");
  }
  if (Math.abs(netDeltaUsd) < Math.max(equity * 0.05, 1)) {
    notes.push("Portfolio is already roughly delta-neutral; hedging is optional.");
  }

  return {
    totalEquityUsd: equity,
    totalAssetsUsd: base.assetsUsd,
    totalDebtUsd: base.debtUsd,
    netDeltaUsd,
    grossExposureUsd,
    directionalRatio,
    deltaByAsset,
    positions,
    il30Pct: il30 * 100,
    lpDown30Pct: lpDown30,
    healthFactor,
    liquidationBufferPct,
    riskScore,
    riskLabel: riskLabelFor(riskScore),
    concentrationPct,
    hedgeRatioRecommended,
    scenarios,
    notes,
    generatedAt: now.toISOString(),
  };
}

/** Mark-to-market value of one LP at a given shock, exposed for the payoff engine. */
export function lpValueAtShock(lp: LpPosition, shockPct: number): number {
  return lpValueUsd(lp, shockPct);
}
