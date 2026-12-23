import { describe, expect, it } from "vitest";
import {
  DEFAULT_POLICY,
  ROUTER_ADDRESSES,
  buildHedgeOrder,
  buildHedgeTransaction,
  buildTypedData,
  createSessionId,
  encodeOrderForLog,
  rankStrategies,
  simulateHedge,
} from "@hedgecopilot/core";
import { loadFixture, strategyById } from "./helpers";

const FIXED_NOW = new Date("2026-03-01T12:00:00.000Z");

describe("rankStrategies", () => {
  it("produces the four expected plans, sorted by score", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    expect(fixture.strategies.map((s) => s.id).sort()).toEqual([
      "derive-testnet-protective-put",
      "derive-testnet-put-collar",
      "gmx-v2-testnet-perp-short",
      "hyperliquid-testnet-perp-short",
    ]);
    const scores = fixture.strategies.map((s) => s.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    expect(fixture.strategies.every((s) => s.score >= 0 && s.score <= 100)).toBe(true);
  });

  it("caps notional by explicit hedge ratio", async () => {
    const full = await loadFixture("whale-eth-lp", { hedgeRatio: 1 });
    const half = await loadFixture("whale-eth-lp", { hedgeRatio: 0.5 });
    const exposure = full.risk.deltaByAsset
      .filter((e) => e.symbol === "ETH" || e.symbol === "wstETH")
      .reduce((acc, e) => acc + Math.max(e.netDeltaUsd, 0), 0);
    const cap = Math.min(exposure, DEFAULT_POLICY.maxNotionalUsd);
    const fullNotional = strategyById(full, "hyperliquid-testnet-perp-short").notionalUsd;
    const halfNotional = strategyById(half, "hyperliquid-testnet-perp-short").notionalUsd;
    expect(fullNotional).toBeCloseTo(cap, 2);
    expect(halfNotional).toBeCloseTo(Math.min(exposure * 0.5, DEFAULT_POLICY.maxNotionalUsd), 2);
    expect(halfNotional).toBeLessThan(fullNotional);
  });

  it("keeps every strategy inside the policy caps", async () => {
    const policy = { ...DEFAULT_POLICY, maxLeverage: 1.4, maxSlippageBps: 12, maxNotionalUsd: 150_000 };
    const fixture = await loadFixture("whale-eth-lp", { policy });
    expect(fixture.strategies.length).toBe(4);
    for (const strategy of fixture.strategies) {
      expect(strategy.leverage).toBeLessThanOrEqual(policy.maxLeverage);
      expect(strategy.slippageBps).toBeLessThanOrEqual(policy.maxSlippageBps);
      expect(strategy.notionalUsd).toBeLessThanOrEqual(policy.maxNotionalUsd);
      expect(strategy.marginUsd).toBeGreaterThan(0);
      expect(strategy.costUsd).toBeGreaterThanOrEqual(0);
      expect(strategy.stopLossUsd).toBeGreaterThan(0);
      expect(strategy.legs.length).toBeGreaterThan(0);
      expect(strategy.rationale.length).toBeGreaterThan(20);
    }
  });

  it("keeps the hedge notional inside the underlying delta", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const strategy = strategyById(fixture, "hyperliquid-testnet-perp-short");
    const ethExposure = fixture.risk.deltaByAsset
      .filter((e) => e.symbol === "ETH" || e.symbol === "wstETH")
      .reduce((acc, e) => acc + Math.max(e.netDeltaUsd, 0), 0);
    expect(strategy.notionalUsd).toBeLessThanOrEqual(ethExposure + 1);
  });

  it("places perp stops above entry and put strikes below it", async () => {
    const fixture = await loadFixture("whale-eth-lp");
    const perp = strategyById(fixture, "hyperliquid-testnet-perp-short");
    const put = strategyById(fixture, "derive-testnet-protective-put");
    const collar = strategyById(fixture, "derive-testnet-put-collar");
    expect(perp.stopLossUsd).toBeGreaterThan(perp.entryPriceUsd);
    expect(put.strikeUsd!).toBeLessThan(put.entryPriceUsd);
    expect(collar.strikeUsd!).toBeLessThan(collar.entryPriceUsd);
    expect(collar.callStrikeUsd!).toBeGreaterThan(collar.entryPriceUsd);
    expect(put.premiumUsd).toBeGreaterThan(0);
  });

  it("selects the BTC market for the BTC treasury", async () => {
    const fixture = await loadFixture("btc-treasury");
    const strategy = strategyById(fixture, "hyperliquid-testnet-perp-short");
    expect(strategy.market.startsWith("BTC")).toBe(true);
    expect(strategy.entryPriceUsd).toBeGreaterThan(50_000);
  });

  it("returns no strategies when there is no hedgeable delta", () => {
    const strategies = rankStrategies({
      portfolio: {
        address: "0x0000000000000000000000000000000000000002",
        label: "Stables",
        scannedAt: FIXED_NOW.toISOString(),
        source: "mock",
        chainId: 421_614,
        chainName: "Arbitrum Sepolia",
        holdings: [{ symbol: "USDC", amount: 100_000, priceUsd: 1, location: "Wallet" }],
        lps: [],
        lending: [],
        prices: {
          ETH: 3120,
          BTC: 96400,
          SOL: 188,
          ARB: 0.71,
          OP: 1.62,
          AVAX: 27.4,
          USDC: 1,
          USDT: 1,
          DAI: 1,
          wstETH: 3630,
        },
      },
      risk: {
        totalEquityUsd: 100_000,
        totalAssetsUsd: 100_000,
        totalDebtUsd: 0,
        netDeltaUsd: 0,
        grossExposureUsd: 0,
        directionalRatio: 0,
        deltaByAsset: [],
        positions: [],
        il30Pct: 0,
        lpDown30Pct: 0,
        healthFactor: null,
        liquidationBufferPct: null,
        riskScore: 0,
        riskLabel: "low",
        concentrationPct: 0,
        hedgeRatioRecommended: 0,
        scenarios: [],
        notes: [],
        generatedAt: FIXED_NOW.toISOString(),
      },
      policy: DEFAULT_POLICY,
    });
    expect(strategies).toEqual([]);
  });
});

describe("buildHedgeTransaction", () => {
  async function build() {
    const fixture = await loadFixture("whale-eth-lp", { now: FIXED_NOW });
    const strategy = strategyById(fixture, "hyperliquid-testnet-perp-short");
    const payload = buildHedgeTransaction(strategy, {
      portfolio: fixture.portfolio,
      risk: fixture.risk,
      nonce: 42n,
      now: FIXED_NOW,
    });
    return { fixture, strategy, payload };
  }

  it("produces a deterministic, self-consistent payload", async () => {
    const { payload: a } = await build();
    const { payload: b } = await build();
    expect(a.sessionId).toBe(b.sessionId);
    expect(a.data).toBe(b.data);
    expect(a.expectedTxHash).toBe(b.expectedTxHash);
    expect(a.typedData).toEqual(b.typedData);
    expect(a.sessionId).toMatch(/^0x[0-9a-f]{64}$/);
    expect(a.data.startsWith("0x")).toBe(true);
    expect(a.data.length).toBeGreaterThan(400);
    expect(a.value).toBe("0x0");
  });

  it("targets the venue router and pins the domain", async () => {
    const { strategy, payload } = await build();
    expect(payload.to).toBe(ROUTER_ADDRESSES[strategy.venue]);
    expect(payload.chainId).toBe(421_614);
    expect(payload.chainName).toBe("Arbitrum Sepolia");
    expect(payload.typedData.domain.name).toBe("HedgeCopilot");
    expect(payload.typedData.domain.chainId).toBe(421_614);
    expect(payload.typedData.domain.verifyingContract).toBe(payload.to);
    expect(payload.typedData.primaryType).toBe("HedgeOrder");
    expect(payload.typedData.types.HedgeOrder).toHaveLength(10);
  });

  it("serializes numbers as decimal strings for wallets", async () => {
    const { payload, strategy } = await build();
    const message = payload.typedData.message;
    expect(Number(message.notionalUsd)).toBeCloseTo(strategy.notionalUsd, 6);
    expect(message.leverageBps).toBe(String(Math.round(strategy.leverage * 10_000)));
    expect(message.slippageBps).toBe(String(strategy.slippageBps));
    expect(message.nonce).toBe("42");
    expect(payload.order.side).toBe(1);
    expect(payload.order.market).toMatch(/^0x[0-9a-f]{64}$/);
    expect(payload.order.expiry).toBe(Math.floor(Date.parse(strategy.expiry) / 1000));
  });

  it("attaches a successful simulation", async () => {
    const { payload, strategy, fixture } = await build();
    expect(payload.simulation.success).toBe(true);
    expect(payload.simulation.expectedMarginImpactUsd).toBeCloseTo(strategy.marginUsd, 2);
    expect(payload.simulation.estimatedGasUsd).toBeGreaterThan(0);
    expect(payload.simulation.reverts).toEqual([]);
    expect(simulateHedge(strategy, fixture.risk, fixture.portfolio).notes.length).toBe(3);
  });

  it("derives stable session ids and order logs", async () => {
    const { payload, strategy, fixture } = await build();
    expect(createSessionId(fixture.portfolio.address, strategy, 42n)).toBe(payload.sessionId);
    expect(createSessionId(fixture.portfolio.address, strategy, 43n)).not.toBe(payload.sessionId);
    const log = encodeOrderForLog(payload.order);
    expect(log.startsWith("0x")).toBe(true);
    expect(log.length).toBeGreaterThan(2);
  });

  it("builds typed data independently of the router", async () => {
    const { payload } = await build();
    const typed = buildTypedData(payload.order, 421_614, ROUTER_ADDRESSES["derive-testnet"]);
    expect(typed.domain.verifyingContract).toBe(ROUTER_ADDRESSES["derive-testnet"]);
    expect(typed.message.sessionId).toBe(payload.order.sessionId);
    expect(buildHedgeOrder).toBeTypeOf("function");
  });
});
