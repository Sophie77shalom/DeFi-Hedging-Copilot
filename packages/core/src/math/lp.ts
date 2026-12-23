import type { LpPosition } from "../types";

const LOG_1_0001 = Math.log(1.0001);

/** sqrt(1.0001^tick) without overflow for large ticks. */
export function tickToSqrtPrice(tick: number): number {
  return Math.exp((tick * LOG_1_0001) / 2);
}

export function tickToPrice(tick: number): number {
  return Math.exp(tick * LOG_1_0001);
}

export function priceToTick(priceRatio: number): number {
  if (!(priceRatio > 0)) return 0;
  return Math.log(priceRatio) / LOG_1_0001;
}

export interface TokenAmounts {
  amount0: number;
  amount1: number;
}

/**
 * Uniswap-v3 amount formulas for a position of liquidity `L` between
 * sqrtPa..sqrtPb, marked at sqrtP.
 */
export function amountsForLiquidity(
  liquidity: number,
  sqrtP: number,
  sqrtA: number,
  sqrtB: number,
): TokenAmounts {
  if (!(liquidity > 0) || sqrtB <= sqrtA) return { amount0: 0, amount1: 0 };
  if (sqrtP <= sqrtA) {
    return { amount0: liquidity * (1 / sqrtA - 1 / sqrtB), amount1: 0 };
  }
  if (sqrtP >= sqrtB) {
    return { amount0: 0, amount1: liquidity * (sqrtB - sqrtA) };
  }
  return {
    amount0: liquidity * (1 / sqrtP - 1 / sqrtB),
    amount1: liquidity * (sqrtP - sqrtA),
  };
}

/** Inverse of amountsForLiquidity, used to seed fixture positions. */
export function liquidityForAmounts(
  amount0: number,
  amount1: number,
  sqrtP: number,
  sqrtA: number,
  sqrtB: number,
): number {
  if (sqrtB <= sqrtA) return 0;
  if (sqrtP <= sqrtA) {
    return amount0 > 0 ? amount0 / (1 / sqrtA - 1 / sqrtB) : 0;
  }
  if (sqrtP >= sqrtB) {
    return amount1 > 0 ? amount1 / (sqrtB - sqrtA) : 0;
  }
  const l0 = amount0 / (1 / sqrtP - 1 / sqrtB);
  const l1 = amount1 / (sqrtP - sqrtA);
  const candidates = [l0, l1].filter((v) => Number.isFinite(v) && v > 0);
  return candidates.length > 0 ? Math.min(...candidates) : 0;
}

function shiftedSqrtPrice(lp: LpPosition, shockPct: number): number {
  const shiftTicks = shockPct === 0 ? 0 : Math.log(1 + shockPct / 100) / LOG_1_0001;
  return tickToSqrtPrice(lp.currentTick + shiftTicks);
}

export function rangeStatus(lp: LpPosition): "in-range" | "below" | "above" {
  if (lp.currentTick < lp.tickLower) return "below";
  if (lp.currentTick > lp.tickUpper) return "above";
  return "in-range";
}

export function positionAmounts(lp: LpPosition, shockPct = 0): TokenAmounts {
  const sqrtP = shiftedSqrtPrice(lp, shockPct);
  return amountsForLiquidity(
    lp.liquidity,
    sqrtP,
    tickToSqrtPrice(lp.tickLower),
    tickToSqrtPrice(lp.tickUpper),
  );
}

export function currentAmounts(lp: LpPosition): TokenAmounts {
  return positionAmounts(lp, 0);
}

export function lpValueUsd(lp: LpPosition, shockPct = 0): number {
  const { amount0, amount1 } = positionAmounts(lp, shockPct);
  const p0 = lp.price0Usd * (1 + shockPct / 100);
  return amount0 * p0 + amount1 * lp.price1Usd;
}

/**
 * Impermanent loss against holding the baseline composition, expressed as a
 * fraction (e.g. -0.041 = 4.1% worse than HODL). Negative when in a loss.
 */
export function lpImpermanentLoss(lp: LpPosition, shockPct = 0): number {
  const base = currentAmounts(lp);
  const { amount0, amount1 } = positionAmounts(lp, shockPct);
  const p0 = lp.price0Usd * (1 + shockPct / 100);
  const lpValue = amount0 * p0 + amount1 * lp.price1Usd;
  const hodlValue = base.amount0 * p0 + base.amount1 * lp.price1Usd;
  if (!(hodlValue > 0)) return 0;
  return lpValue / hodlValue - 1;
}

/**
 * Dollar delta of a v3 position assuming token1 is the quote asset:
 * dV/dP * P equals the mark-to-market value of the token0 leg while in range,
 * and zero once the position is fully converted.
 */
export function lpDeltaUsd(lp: LpPosition): number {
  const { amount0 } = currentAmounts(lp);
  return amount0 * lp.price0Usd;
}
