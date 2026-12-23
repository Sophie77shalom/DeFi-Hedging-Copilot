import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRICES,
  computeRiskReport,
  lpValueAtShock,
  makeLp,
  shockedPrice,
  valuePortfolio,
} from "@hedgecopilot/core";
import { loadFixture } from "./helpers";

describe("shockedPrice", () => {
  it("applies the ETH shock to ETH and wstETH", () => {
    expect(shockedPrice(3120, "ETH", { eth: -10 })).toBeCloseTo(2808, 6);
    expect(shockedPrice(3630, "wstETH", { eth: 10 })).toBeCloseTo(3993, 6);
  });

  it("applies the BTC shock only to BTC", () => {
    expect(shockedPrice(96_400, "BTC", { eth: -20, btc: 5 })).toBeCloseTo(101_220, 6);
  });

  it("leaves stables untouched", () => {
    expect(shockedPrice(1, "USDC", { eth: -40, btc: 40 })).toBe(1);
  });
});

describe("valuePortfolio", () => {
  it("equity equals assets minus debt", async () => {
    const { portfolio } = await loadFixture("whale-eth-lp");
    const valuation = valuePortfolio(portfolio);
    expect(valuation.equityUsd).toBeCloseTo(valuation.assetsUsd - valuation.debtUsd, 6);
    expect(valuation.assetsUsd).toBeGreaterThan(0);
  });

  it("devalues the book on a negative ETH shock", async () => {
    const { portfolio } = await loadFixture("whale-eth-lp");
    const base = valuePortfolio(portfolio);
    const down = valuePortfolio(portfolio, { eth: -30 });
    expect(down.equityUsd).toBeLessThan(base.equityUsd);
  });
});

describe("computeRiskReport", () => {
  it("computes a coherent report for the whale preset", async () => {
    const { risk } = await loadFixture("whale-eth-lp");
    expect(risk.totalEquityUsd).toBeGreaterThan(0);
    expect(risk.totalAssetsUsd).toBeGreaterThan(risk.totalDebtUsd);
    expect(risk.netDeltaUsd).toBeGreaterThan(0);
    expect(risk.directionalRatio).toBeGreaterThan(0);
    expect(risk.directionalRatio).toBeLessThanOrEqual(1);
    expect(risk.riskScore).toBeGreaterThanOrEqual(0);
    expect(risk.riskScore).toBeLessThanOrEqual(100);
    expect(["low", "moderate", "elevated", "critical"]).toContain(risk.riskLabel);
    expect(risk.scenarios).toHaveLength(9);
    expect(risk.il30Pct).toBeLessThanOrEqual(0);
    expect(risk.positions.length).toBeGreaterThan(0);
  });

  it("sums per-asset delta into net delta", async () => {
    const { risk } = await loadFixture("whale-eth-lp");
    const sum = risk.deltaByAsset.reduce((acc, e) => acc + e.netDeltaUsd, 0);
    expect(sum).toBeCloseTo(risk.netDeltaUsd, 0);
  });

  it("reports a safe health factor and buffer on the Aave leg", async () => {
    const { risk } = await loadFixture("whale-eth-lp");
    expect(risk.healthFactor).not.toBeNull();
    expect(risk.healthFactor!).toBeGreaterThan(1);
    expect(risk.liquidationBufferPct!).toBeGreaterThan(0);
  });

  it("scores a stable book below a directional book", async () => {
    const stable = await loadFixture("stable-yield");
    const whale = await loadFixture("whale-eth-lp");
    expect(Math.abs(stable.risk.netDeltaUsd)).toBeLessThan(Math.abs(whale.risk.netDeltaUsd));
    expect(stable.risk.riskScore).toBeLessThanOrEqual(whale.risk.riskScore);
  });

  it("recommends a hedge ratio inside the 0-1 range", async () => {
    const { risk } = await loadFixture("btc-treasury");
    expect(risk.hedgeRatioRecommended).toBeGreaterThanOrEqual(0);
    expect(risk.hedgeRatioRecommended).toBeLessThanOrEqual(1);
    expect(risk.deltaByAsset.some((e) => e.symbol === "BTC")).toBe(true);
  });

  it("reports zero health factor pressure when there is no debt", async () => {
    const portfolio = {
      address: "0x0000000000000000000000000000000000000001" as const,
      label: "Spot only",
      scannedAt: new Date().toISOString(),
      source: "mock" as const,
      chainId: 421_614,
      chainName: "Arbitrum Sepolia",
      holdings: [{ symbol: "ETH" as const, amount: 10, priceUsd: DEFAULT_PRICES.ETH, location: "Wallet" }],
      lps: [],
      lending: [],
      prices: { ...DEFAULT_PRICES },
    };
    const report = computeRiskReport(portfolio);
    expect(report.healthFactor).toBeNull();
    expect(report.netDeltaUsd).toBeCloseTo(10 * DEFAULT_PRICES.ETH, 6);
    expect(report.riskLabel).not.toBe("critical");
  });
});

describe("lpValueAtShock", () => {
  it("marks an LP down at a negative shock", () => {
    const lp = makeLp({
      id: "lp-delta",
      protocol: "uniswap-v3",
      pair: ["ETH", "USDC"],
      feeTierBps: 30,
      rangePct: 50,
      amount0: 10,
      amount1: 31_200,
      prices: DEFAULT_PRICES,
    });
    expect(lpValueAtShock(lp, 0)).toBeGreaterThan(0);
    expect(lpValueAtShock(lp, -30)).toBeLessThan(lpValueAtShock(lp, 0));
  });
});
