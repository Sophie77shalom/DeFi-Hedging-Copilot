import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRICES,
  amountsForLiquidity,
  currentAmounts,
  liquidityForAmounts,
  lpDeltaUsd,
  lpImpermanentLoss,
  lpValueUsd,
  makeLp,
  positionAmounts,
  priceToTick,
  rangeStatus,
  tickToPrice,
  tickToSqrtPrice,
} from "@hedgecopilot/core";

const lp = makeLp({
  id: "lp-eth-usdc-test",
  protocol: "uniswap-v3",
  pair: ["ETH", "USDC"],
  feeTierBps: 30,
  rangePct: 40,
  amount0: 20,
  amount1: 60_000,
  prices: DEFAULT_PRICES,
});

describe("tick conversion", () => {
  it("maps tick 0 to price 1", () => {
    expect(tickToPrice(0)).toBeCloseTo(1, 12);
    expect(tickToSqrtPrice(0)).toBeCloseTo(1, 12);
  });

  it("round-trips prices through ticks", () => {
    for (const price of [0.25, 1, 1.0001, 3.5, 3120]) {
      expect(tickToPrice(priceToTick(price))).toBeCloseTo(price, 6);
    }
  });

  it("keeps sqrt(price) squared equal to price", () => {
    const tick = 83_000;
    expect(tickToSqrtPrice(tick) ** 2).toBeCloseTo(tickToPrice(tick), 8);
  });
});

describe("amountsForLiquidity", () => {
  it("holds only token0 below the range", () => {
    const amounts = amountsForLiquidity(1_000, 0.5, 1, 2);
    expect(amounts.amount1).toBe(0);
    expect(amounts.amount0).toBeCloseTo(500, 6);
  });

  it("holds only token1 above the range", () => {
    const amounts = amountsForLiquidity(1_000, 3, 1, 2);
    expect(amounts.amount0).toBe(0);
    expect(amounts.amount1).toBeCloseTo(1_000, 6);
  });

  it("holds both tokens inside the range", () => {
    const amounts = amountsForLiquidity(1_000, 1.5, 1, 2);
    expect(amounts.amount0).toBeGreaterThan(0);
    expect(amounts.amount1).toBeGreaterThan(0);
  });

  it("returns zero for degenerate liquidity or bounds", () => {
    expect(amountsForLiquidity(0, 1.5, 1, 2)).toEqual({ amount0: 0, amount1: 0 });
    expect(amountsForLiquidity(1_000, 1.5, 2, 2)).toEqual({ amount0: 0, amount1: 0 });
  });
});

describe("liquidityForAmounts", () => {
  it("inverts amountsForLiquidity inside the range", () => {
    const liquidity = 1_000_000;
    const { amount0, amount1 } = amountsForLiquidity(liquidity, 1.5, 1, 2);
    expect(liquidityForAmounts(amount0, amount1, 1.5, 1, 2)).toBeCloseTo(liquidity, 4);
  });

  it("derives liquidity from token0 below range and token1 above range", () => {
    expect(liquidityForAmounts(500, 0, 0.5, 1, 2)).toBeCloseTo(1_000, 6);
    expect(liquidityForAmounts(0, 1_000, 3, 1, 2)).toBeCloseTo(1_000, 6);
  });
});

describe("position shock behaviour", () => {
  it("seeds an in-range concentrated position", () => {
    expect(lp.liquidity).toBeGreaterThan(0);
    expect(rangeStatus(lp)).toBe("in-range");
    const amounts = currentAmounts(lp);
    expect(amounts.amount0).toBeGreaterThan(0);
    expect(amounts.amount1).toBeGreaterThan(0);
  });

  it("converts token0 into token1 as price rises", () => {
    const base = positionAmounts(lp, 0);
    const up = positionAmounts(lp, 25);
    const down = positionAmounts(lp, -25);
    expect(up.amount0).toBeLessThan(base.amount0);
    expect(up.amount1).toBeGreaterThan(base.amount1);
    expect(down.amount0).toBeGreaterThan(base.amount0);
    expect(down.amount1).toBeLessThan(base.amount1);
  });

  it("reports zero token0 once fully above the range", () => {
    const above = { ...lp, currentTick: lp.tickUpper + 500 };
    expect(rangeStatus(above)).toBe("above");
    expect(currentAmounts(above).amount0).toBe(0);
    expect(lpDeltaUsd(above)).toBe(0);
  });

  it("reports positive dollar delta while in range", () => {
    expect(lpDeltaUsd(lp)).toBeGreaterThan(0);
    expect(lpDeltaUsd(lp)).toBeCloseTo(currentAmounts(lp).amount0 * lp.price0Usd, 6);
  });
});

describe("value and impermanent loss", () => {
  it("is exactly HODL at a zero shock", () => {
    expect(lpImpermanentLoss(lp, 0)).toBeCloseTo(0, 10);
  });

  it("underperforms HODL for large moves in either direction", () => {
    for (const shock of [-30, -20, 20, 30]) {
      expect(lpImpermanentLoss(lp, shock)).toBeLessThan(0);
    }
  });

  it("loses value when the volatile leg drops", () => {
    expect(lpValueUsd(lp, -30)).toBeLessThan(lpValueUsd(lp, 0));
  });
});
