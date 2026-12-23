import { describe, expect, it } from "vitest";
import {
  PRESET_WALLETS,
  buildPayoffCurve,
  computeRiskReport,
  findPresetByAddress,
  findPresetById,
  hedgePnlAt,
  scanPortfolio,
  summarize,
  volForSymbol,
  DEFAULT_SHOCKS,
} from "@hedgecopilot/core";
import { getAddress } from "viem";
import { loadFixture, strategyById } from "./helpers";

const UNKNOWN = "0x1234567890AbcdEF1234567890aBcdef12345678";

describe("preset registry", () => {
  it("exposes five unique presets with checksummed addresses", () => {
    expect(PRESET_WALLETS).toHaveLength(5);
    expect(new Set(PRESET_WALLETS.map((p) => p.id)).size).toBe(5);
    for (const preset of PRESET_WALLETS) {
      expect(preset.address).toBe(getAddress(preset.address));
      expect(preset.label.length).toBeGreaterThan(0);
    }
  });

  it("resolves presets by id and by address", () => {
    const whale = findPresetById("whale-eth-lp");
    expect(whale).toBeDefined();
    expect(findPresetByAddress(whale!.address.toLowerCase())?.id).toBe("whale-eth-lp");
    expect(findPresetById("does-not-exist")).toBeUndefined();
  });
});

describe("scanPortfolio", () => {
  it("rejects invalid addresses", async () => {
    await expect(scanPortfolio("not-an-address")).rejects.toThrow(/invalid evm address/i);
    await expect(scanPortfolio("0x1234")).rejects.toThrow(/invalid evm address/i);
  });

  it("is deterministic for the same preset", async () => {
    const a = await scanPortfolio(PRESET_WALLETS[0]!.address, { presetId: "whale-eth-lp", mode: "mock" });
    const b = await scanPortfolio(PRESET_WALLETS[0]!.address, { presetId: "whale-eth-lp", mode: "mock" });
    expect(a.portfolio.holdings).toEqual(b.portfolio.holdings);
    expect(a.portfolio.lps).toEqual(b.portfolio.lps);
    expect(a.portfolio.lending).toEqual(b.portfolio.lending);
    expect(a.portfolio.prices).toEqual(b.portfolio.prices);
    expect(a.portfolio.source).toBe("mock");
    expect(a.warnings).toEqual([]);
  });

  it("applies price overrides to spot and LP legs", async () => {
    const scan = await scanPortfolio(PRESET_WALLETS[0]!.address, {
      presetId: "whale-eth-lp",
      mode: "mock",
      prices: { ETH: 4_000 },
    });
    expect(scan.portfolio.prices.ETH).toBe(4_000);
    const eth = scan.portfolio.holdings.find((h) => h.symbol === "ETH");
    expect(eth?.priceUsd).toBe(4_000);
    const lp = scan.portfolio.lps[0];
    expect(lp?.price0Usd).toBe(4_000);
  });

  it("ignores RPC failures in mock mode", async () => {
    const scan = await scanPortfolio(PRESET_WALLETS[0]!.address, {
      presetId: "whale-eth-lp",
      mode: "mock",
      rpcUrl: "http://127.0.0.1:9/unreachable",
    });
    expect(scan.portfolio.source).toBe("mock");
    expect(scan.warnings).toEqual([]);
  });

  it("builds a deterministic synthetic profile for unknown wallets", async () => {
    const a = await scanPortfolio(UNKNOWN, { mode: "mock" });
    const b = await scanPortfolio(UNKNOWN.toLowerCase(), { mode: "mock" });
    expect(a.portfolio.holdings).toEqual(b.portfolio.holdings);
    expect(a.portfolio.lps).toEqual(b.portfolio.lps);
    expect(a.portfolio.degradedReason).toBeTruthy();
    expect(a.warnings.length).toBeGreaterThan(0);
    expect(a.portfolio.address.toLowerCase()).toBe(UNKNOWN.toLowerCase());
  });

  it("sends a different synthetic profile for a different address", async () => {
    const a = await scanPortfolio(UNKNOWN, { mode: "mock" });
    const b = await scanPortfolio("0x9876543210fedcba9876543210fedcba98765432", { mode: "mock" });
    expect(JSON.stringify(a.portfolio.holdings)).not.toBe(JSON.stringify(b.portfolio.holdings));
  });
});

describe("buildPayoffCurve", () => {
  it("sweeps 41 shocks by default", () => {
    expect(DEFAULT_SHOCKS).toHaveLength(41);
    expect(DEFAULT_SHOCKS[0]).toBe(-40);
    expect(DEFAULT_SHOCKS[DEFAULT_SHOCKS.length - 1]).toBe(40);
  });

  it("returns a flat hedge PnL when unhedged", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const curve = buildPayoffCurve({
      portfolio: fixture.portfolio,
      strategy: null,
      risk: fixture.risk,
      marketSymbol: "ETH",
    });
    expect(curve.hedged).toBe(false);
    expect(curve.points).toHaveLength(41);
    expect(curve.points.every((p) => p.hedgePnlUsd === 0)).toBe(true);
    expect(curve.points.every((p) => p.hedgedUsd === p.unhedgedUsd)).toBe(true);
    expect(curve.summary.hedgeCostUsd).toBe(0);
    expect(curve.summary.protectionRatio).toBe(0);
    expect(curve.summary.maxDrawdownUnhedgedPct).toBeLessThan(0);
  });

  it("protects the downside with a perp short", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const strategy = strategyById(fixture, "hyperliquid-testnet-perp-short");
    const curve = buildPayoffCurve({
      portfolio: fixture.portfolio,
      strategy,
      risk: fixture.risk,
      marketSymbol: "ETH",
    });
    expect(curve.hedged).toBe(true);
    expect(curve.summary.protectionRatio).toBeGreaterThan(0.5);
    expect(curve.summary.maxDrawdownHedgedPct).toBeGreaterThan(curve.summary.maxDrawdownUnhedgedPct);
    expect(curve.summary.worstCaseHedgedUsd).toBeGreaterThan(curve.summary.worstCaseUnhedgedUsd);
    expect(curve.summary.breakevenShockPct).not.toBeNull();

    const crash = curve.points.find((p) => p.shockPct === -40)!;
    const rally = curve.points.find((p) => p.shockPct === 40)!;
    expect(crash.hedgePnlUsd).toBeGreaterThan(0);
    expect(rally.hedgePnlUsd).toBeLessThan(0);
  });

  it("prices a drawdown floor with a protective put", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const strategy = strategyById(fixture, "derive-testnet-protective-put");
    const curve = buildPayoffCurve({
      portfolio: fixture.portfolio,
      strategy,
      risk: fixture.risk,
      marketSymbol: "ETH",
      shocks: [-40, -20, 0, 20, 40],
    });
    const crash = curve.points[0]!;
    expect(crash.hedgePnlUsd).toBeGreaterThan(0);
    const flat = curve.points[2]!;
    expect(flat.hedgePnlUsd).toBeCloseTo(-strategy.premiumUsd - strategy.notionalUsd * (strategy.slippageBps / 10_000), 2);
  });

  it("caps upside with a collar", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const strategy = strategyById(fixture, "derive-testnet-put-collar");
    const curve = buildPayoffCurve({
      portfolio: fixture.portfolio,
      strategy,
      risk: fixture.risk,
      marketSymbol: "ETH",
      shocks: [-40, 0, 60],
    });
    const rally = curve.points.find((p) => p.shockPct === 60)!;
    expect(rally.hedgePnlUsd).toBeLessThan(0);
    expect(strategy.callStrikeUsd!).toBeGreaterThan(strategy.entryPriceUsd);
  });

  it("carries the secondary shock into the other major", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const curve = buildPayoffCurve({
      portfolio: fixture.portfolio,
      risk: fixture.risk,
      marketSymbol: "ETH",
      secondaryShockPct: -20,
      shocks: [0],
    });
    expect(curve.points[0]!.btcPriceUsd).toBeCloseTo(fixture.portfolio.prices.BTC * 0.8, 2);
  });

  it("selects BTC for the treasury preset", async () => {
    const fixture = await loadFixture("btc-treasury");
    const curve = buildPayoffCurve({ portfolio: fixture.portfolio, risk: fixture.risk });
    expect(curve.points[0]!.btcPriceUsd).toBeCloseTo(fixture.portfolio.prices.BTC * 0.6, 2);
  });
});

describe("hedgePnlAt", () => {
  it("marks the hedge to the entry price", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const perp = strategyById(fixture, "hyperliquid-testnet-perp-short");
    const put = strategyById(fixture, "derive-testnet-protective-put");
    const collar = strategyById(fixture, "derive-testnet-put-collar");
    expect(hedgePnlAt(perp, perp.entryPriceUsd)).toBeCloseTo(-perp.costUsd, 6);
    expect(hedgePnlAt(put, put.entryPriceUsd)).toBeCloseTo(
      -put.premiumUsd - put.notionalUsd * (put.slippageBps / 10_000),
      6,
    );
    expect(hedgePnlAt(collar, collar.entryPriceUsd)).toBeCloseTo(
      -collar.premiumUsd - collar.notionalUsd * (collar.slippageBps / 10_000),
      6,
    );
  });

  it("matches the short payoff slope", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const strategy = strategyById(fixture, "hyperliquid-testnet-perp-short");
    const drop = hedgePnlAt(strategy, strategy.entryPriceUsd * 0.8);
    const rise = hedgePnlAt(strategy, strategy.entryPriceUsd * 1.2);
    expect(drop).toBeGreaterThan(0);
    expect(rise).toBeLessThan(0);
    expect(drop + rise).toBeCloseTo(-2 * strategy.costUsd, 2);
  });
});

describe("summarize", () => {
  it("scores drawdowns relative to base equity", () => {
    const summary = summarize(
      [
        { shockPct: -20, ethPriceUsd: 0, btcPriceUsd: 0, unhedgedUsd: -20_000, hedgedUsd: -5_000, hedgePnlUsd: 15_000, ilPct: 0 },
        { shockPct: 20, ethPriceUsd: 0, btcPriceUsd: 0, unhedgedUsd: 10_000, hedgedUsd: 2_000, hedgePnlUsd: -8_000, ilPct: 0 },
      ],
      100_000,
      null,
      100,
    );
    expect(summary.maxDrawdownUnhedgedPct).toBe(-20);
    expect(summary.maxDrawdownHedgedPct).toBe(-5);
    expect(summary.protectionRatio).toBeCloseTo(0.75, 6);
    expect(summary.breakevenShockPct).toBeNull();
  });
});

describe("volForSymbol", () => {
  it("returns base volatility assumptions", () => {
    expect(volForSymbol("ETH")).toBe(62);
    expect(volForSymbol("BTC")).toBe(48);
    expect(volForSymbol("USDC")).toBe(0);
  });
});

describe("risk + simulation integration", () => {
  it("produces a hedged curve for every preset that has delta", async () => {
    for (const preset of PRESET_WALLETS) {
      const scan = await scanPortfolio(preset.address, { presetId: preset.id, mode: "mock" });
      const risk = computeRiskReport(scan.portfolio);
      if (Math.abs(risk.netDeltaUsd) < 1) continue;
      const curve = buildPayoffCurve({ portfolio: scan.portfolio, risk });
      expect(curve.points).toHaveLength(41);
      expect(Number.isFinite(curve.baseEquityUsd)).toBe(true);
    }
  });
});
