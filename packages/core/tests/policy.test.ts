import { describe, expect, it } from "vitest";
import {
  DEFAULT_POLICY,
  ROUTER_ADDRESSES,
  hedgeOrderWithinCaps,
  mapStrategyMarketToSymbol,
  mergePolicy,
  validateHedge,
} from "@hedgecopilot/core";
import { loadFixture, strategyById } from "./helpers";

describe("mergePolicy", () => {
  it("falls back to defaults for missing fields", () => {
    const policy = mergePolicy({ maxLeverage: 2 });
    expect(policy.maxLeverage).toBe(2);
    expect(policy.maxSlippageBps).toBe(DEFAULT_POLICY.maxSlippageBps);
    expect(policy.allowedVenues).toEqual(DEFAULT_POLICY.allowedVenues);
  });

  it("never lets an empty venue list through", () => {
    expect(mergePolicy({ allowedVenues: [] }).allowedVenues).toEqual(DEFAULT_POLICY.allowedVenues);
  });

  it("does not mutate the default policy", () => {
    const merged = mergePolicy({ allowedVenues: ["derive-testnet"] });
    merged.allowedVenues.push("gmx-v2-testnet");
    expect(DEFAULT_POLICY.allowedVenues).toHaveLength(3);
  });
});

describe("validateHedge", () => {
  it("approves a default whale hedge", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const strategy = strategyById(fixture, "hyperliquid-testnet-perp-short");
    const verdict = validateHedge(strategy, {
      risk: fixture.risk,
      policy: DEFAULT_POLICY,
      target: ROUTER_ADDRESSES[strategy.venue],
      openPositionsCount: 0,
    });
    expect(verdict.ok).toBe(true);
    expect(verdict.violations).toEqual([]);
    expect(verdict.checks.length).toBeGreaterThanOrEqual(10);
    expect(verdict.checks.every((c) => c.severity === "blocker" || c.severity === "warning")).toBe(true);
  });

  it("blocks a venue that is not allowlisted", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const strategy = strategyById(fixture, "hyperliquid-testnet-perp-short");
    const verdict = validateHedge(strategy, {
      risk: fixture.risk,
      policy: { ...DEFAULT_POLICY, allowedVenues: ["derive-testnet"] },
      target: ROUTER_ADDRESSES[strategy.venue],
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.violations).toContain("venue-allowlist");
    expect(verdict.checks.find((c) => c.id === "venue-allowlist")?.passed).toBe(false);
  });

  it("blocks leverage above the cap", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const base = strategyById(fixture, "hyperliquid-testnet-perp-short");
    const verdict = validateHedge({ ...base, leverage: 4 }, { risk: fixture.risk, policy: DEFAULT_POLICY });
    expect(verdict.ok).toBe(false);
    expect(verdict.violations).toContain("leverage-cap");
  });

  it("blocks slippage above the cap", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const base = strategyById(fixture, "hyperliquid-testnet-perp-short");
    const verdict = validateHedge({ ...base, slippageBps: 90 }, { risk: fixture.risk, policy: DEFAULT_POLICY });
    expect(verdict.violations).toContain("slippage-cap");
  });

  it("blocks a notional above the absolute cap", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const base = strategyById(fixture, "hyperliquid-testnet-perp-short");
    const verdict = validateHedge(
      { ...base, notionalUsd: DEFAULT_POLICY.maxNotionalUsd + 1 },
      { risk: fixture.risk, policy: DEFAULT_POLICY },
    );
    expect(verdict.violations).toContain("notional-cap");
  });

  it("blocks an expiry inside the minimum window", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const base = strategyById(fixture, "hyperliquid-testnet-perp-short");
    const expiry = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const verdict = validateHedge({ ...base, expiry }, { risk: fixture.risk, policy: DEFAULT_POLICY });
    expect(verdict.violations).toContain("expiry-window");
  });

  it("blocks an expiry beyond the maximum window", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const base = strategyById(fixture, "hyperliquid-testnet-perp-short");
    const expiry = new Date(Date.now() + 120 * 86_400_000).toISOString();
    const verdict = validateHedge({ ...base, expiry }, { risk: fixture.risk, policy: DEFAULT_POLICY });
    expect(verdict.violations).toContain("expiry-window");
  });

  it("blocks a missing stop-loss when required", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const base = strategyById(fixture, "hyperliquid-testnet-perp-short");
    const verdict = validateHedge({ ...base, stopLossUsd: 0 }, { risk: fixture.risk, policy: DEFAULT_POLICY });
    expect(verdict.violations).toContain("stop-loss");

    const relaxed = validateHedge(
      { ...base, stopLossUsd: 0 },
      { risk: fixture.risk, policy: { ...DEFAULT_POLICY, requireStopLoss: false } },
    );
    expect(relaxed.violations).not.toContain("stop-loss");
  });

  it("blocks a perp stop placed below entry", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const base = strategyById(fixture, "hyperliquid-testnet-perp-short");
    const verdict = validateHedge(
      { ...base, stopLossUsd: base.entryPriceUsd * 0.9 },
      { risk: fixture.risk, policy: DEFAULT_POLICY },
    );
    expect(verdict.violations).toContain("stop-loss");
  });

  it("blocks when the concurrent position limit is reached", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const base = strategyById(fixture, "hyperliquid-testnet-perp-short");
    const verdict = validateHedge(base, {
      risk: fixture.risk,
      policy: DEFAULT_POLICY,
      openPositionsCount: DEFAULT_POLICY.maxOpenPositions,
    });
    expect(verdict.violations).toContain("position-count");
  });

  it("enforces the optional router allowlist", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const base = strategyById(fixture, "hyperliquid-testnet-perp-short");
    const router = ROUTER_ADDRESSES[base.venue];

    expect(
      validateHedge(base, {
        risk: fixture.risk,
        policy: { ...DEFAULT_POLICY, allowedTargets: [router] },
        target: router,
      }).ok,
    ).toBe(true);

    const wrong = validateHedge(base, {
      risk: fixture.risk,
      policy: { ...DEFAULT_POLICY, allowedTargets: [router] },
      target: ROUTER_ADDRESSES["gmx-v2-testnet"],
    });
    expect(wrong.ok).toBe(false);
    expect(wrong.violations).toContain("target-allowlist");
  });

  it("blocks a hedge larger than the delta ratio cap", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const base = strategyById(fixture, "hyperliquid-testnet-perp-short");
    const verdict = validateHedge(
      { ...base, notionalUsd: base.notionalUsd * 3 },
      { risk: fixture.risk, policy: { ...DEFAULT_POLICY, maxDeltaHedgeRatio: 1 } },
    );
    expect(verdict.violations).toContain("delta-cap");
  });
});

describe("hedgeOrderWithinCaps", () => {
  it("accepts an order inside every cap", () => {
    expect(
      hedgeOrderWithinCaps(
        { notionalUsd: 50_000, leverageBps: 20_000, slippageBps: 20 },
        DEFAULT_POLICY,
        100_000,
      ),
    ).toBe(true);
  });

  it("rejects leverage, slippage and notional breaches", () => {
    expect(
      hedgeOrderWithinCaps({ notionalUsd: 50_000, leverageBps: 40_000, slippageBps: 10 }, DEFAULT_POLICY, 100_000),
    ).toBe(false);
    expect(
      hedgeOrderWithinCaps({ notionalUsd: 50_000, leverageBps: 20_000, slippageBps: 80 }, DEFAULT_POLICY, 100_000),
    ).toBe(false);
    expect(
      hedgeOrderWithinCaps({ notionalUsd: 200_000, leverageBps: 20_000, slippageBps: 10 }, DEFAULT_POLICY, 100_000),
    ).toBe(false);
    expect(
      hedgeOrderWithinCaps({ notionalUsd: 0, leverageBps: 20_000, slippageBps: 10 }, DEFAULT_POLICY, 100_000),
    ).toBe(false);
  });
});

describe("mapStrategyMarketToSymbol", () => {
  it("maps perp, option and collar markets to the base symbol", () => {
    expect(mapStrategyMarketToSymbol("ETH-PERP")).toBe("ETH");
    expect(mapStrategyMarketToSymbol("BTC-OPT")).toBe("BTC");
    expect(mapStrategyMarketToSymbol("SOL-COLLAR")).toBe("SOL");
  });
});
