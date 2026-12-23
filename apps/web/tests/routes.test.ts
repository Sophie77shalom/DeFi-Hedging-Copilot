import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PRESET_WALLETS } from "@hedgecopilot/core";
import { POST as scanPost } from "@/app/api/positions/scan/route";
import { POST as recommendPost } from "@/app/api/ai/recommend-hedge/route";
import { POST as payoffPost } from "@/app/api/simulation/payoff/route";
import { POST as buildTxPost } from "@/app/api/execution/build-tx/route";
import { POST as recordPost } from "@/app/api/execution/record/route";
import { GET as policyGet, PUT as policyPut } from "@/app/api/policy/route";
import { GET as healthGet } from "@/app/api/health/route";
import { GET as sessionGet } from "@/app/api/sessions/[session]/route";
import { GET as cronGet, POST as cronPost } from "@/app/api/jobs/rebalance-check/route";
import { __resetStoreForTests, listSessions } from "@/lib/store";

const WHALE = PRESET_WALLETS[0]!;
const DUMMY_SIGNATURE = `0x${"11".repeat(65)}`;

function jsonRequest(url: string, body: unknown, init: RequestInit = {}): Request {
  return new Request(`http://localhost${url}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    ...init,
  });
}

beforeEach(() => {
  __resetStoreForTests();
});

afterEach(() => {
  delete process.env.CRON_SECRET;
});

describe("POST /api/positions/scan", () => {
  it("returns a portfolio and risk report for a preset", async () => {
    const res = await scanPost(jsonRequest("/api/positions/scan", { address: WHALE.address, presetId: WHALE.id }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { portfolio: { address: string }; risk: { riskScore: number }; indexer: string };
    expect(body.portfolio.address).toBe(WHALE.address);
    expect(body.risk.riskScore).toBeGreaterThanOrEqual(0);
    expect(body.indexer).toBe("deterministic");
  });

  it("rejects an invalid address", async () => {
    const res = await scanPost(jsonRequest("/api/positions/scan", { address: "0x1234" }));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("Invalid request");
  });

  it("rejects malformed JSON", async () => {
    const res = await scanPost(
      new Request("http://localhost/api/positions/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{not json",
      }),
    );
    expect(res.status).toBe(400);
  });
});

describe("POST /api/ai/recommend-hedge", () => {
  it("returns ranked strategies with a deterministic explanation", async () => {
    const res = await recommendPost(jsonRequest("/api/ai/recommend-hedge", { address: WHALE.address, presetId: WHALE.id }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      strategies: { id: string }[];
      explanation: { mode: string; text: string };
      policy: { maxLeverage: number };
    };
    expect(body.strategies).toHaveLength(4);
    expect(body.explanation.mode).toBe("deterministic");
    expect(body.explanation.text.length).toBeGreaterThan(50);
    expect(body.policy.maxLeverage).toBe(3);
  });

  it("skips the explainer when explain is false", async () => {
    const res = await recommendPost(
      jsonRequest("/api/ai/recommend-hedge", { address: WHALE.address, presetId: WHALE.id, explain: false }),
    );
    const body = (await res.json()) as { explanation: { mode: string; latencyMs: number } };
    expect(body.explanation.mode).toBe("deterministic");
    expect(body.explanation.latencyMs).toBe(0);
  });
});

describe("POST /api/simulation/payoff", () => {
  it("returns a hedged curve for a strategy kind", async () => {
    const res = await payoffPost(jsonRequest("/api/simulation/payoff", { presetId: WHALE.id, kind: "perp-short" }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      curve: { points: unknown[]; hedged: boolean };
      strategy: { kind: string } | null;
      marketSymbol: string;
    };
    expect(body.curve.points).toHaveLength(41);
    expect(body.curve.hedged).toBe(true);
    expect(body.strategy?.kind).toBe("perp-short");
    expect(body.marketSymbol).toBe("ETH");
  });

  it("returns the unhedged curve when requested", async () => {
    const res = await payoffPost(jsonRequest("/api/simulation/payoff", { presetId: WHALE.id, kind: "unhedged" }));
    const body = (await res.json()) as { curve: { hedged: boolean }; strategy: unknown };
    expect(body.curve.hedged).toBe(false);
    expect(body.strategy).toBeNull();
  });

  it("validates the shock range", async () => {
    const res = await payoffPost(
      jsonRequest("/api/simulation/payoff", { presetId: WHALE.id, secondaryShockPct: 120 }),
    );
    expect(res.status).toBe(400);
  });
});

describe("POST /api/execution/build-tx", () => {
  it("builds a signable session without broadcasting", async () => {
    const res = await buildTxPost(
      jsonRequest("/api/execution/build-tx", {
        address: WHALE.address,
        presetId: WHALE.id,
        strategyId: "hyperliquid-testnet-perp-short",
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      sessionId: string;
      verdict: { ok: boolean };
      payload: { to: string; data: string; typedData: { domain: { chainId: number } } };
      session: { status: string };
    };
    expect(body.ok).toBe(true);
    expect(body.sessionId).toMatch(/^0x[0-9a-f]{64}$/);
    expect(body.verdict.ok).toBe(true);
    expect(body.payload.data.startsWith("0x")).toBe(true);
    expect(body.payload.typedData.domain.chainId).toBe(421_614);
    expect(body.session.status).toBe("proposed");

    const sessions = await listSessions(10);
    expect(sessions.some((s) => s.id === body.sessionId)).toBe(false);
  });

  it("returns 404 for an unknown strategy", async () => {
    const res = await buildTxPost(
      jsonRequest("/api/execution/build-tx", {
        address: WHALE.address,
        presetId: WHALE.id,
        strategyId: "nope",
      }),
    );
    expect(res.status).toBe(404);
    const body = (await res.json()) as { availableStrategies: string[] };
    expect(body.availableStrategies).toContain("hyperliquid-testnet-perp-short");
  });

  it("blocks a draft policy that excludes the venue", async () => {
    const res = await buildTxPost(
      jsonRequest("/api/execution/build-tx", {
        address: WHALE.address,
        presetId: WHALE.id,
        strategyId: "hyperliquid-testnet-perp-short",
        dryRun: true,
        draftPolicy: { allowedVenues: ["derive-testnet"] },
      }),
    );
    expect(res.status).toBe(422);
    const body = (await res.json()) as {
      ok: boolean;
      verdict: { ok: boolean; violations: string[] };
      error: string;
    };
    expect(body.ok).toBe(false);
    expect(body.verdict.ok).toBe(false);
    expect(body.verdict.violations).toContain("venue-allowlist");
    expect(body.error).toMatch(/policy firewall rejected/i);
  });

  it("approves a draft policy dry run inside the caps", async () => {
    const res = await buildTxPost(
      jsonRequest("/api/execution/build-tx", {
        address: WHALE.address,
        presetId: WHALE.id,
        strategyId: "hyperliquid-testnet-perp-short",
        dryRun: true,
        draftPolicy: { maxLeverage: 3, maxSlippageBps: 50 },
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; preview: { data: string } };
    expect(body.ok).toBe(true);
    expect(body.preview.data.startsWith("0x")).toBe(true);
  });

  it("rejects a draft policy outside dry runs", async () => {
    const res = await buildTxPost(
      jsonRequest("/api/execution/build-tx", {
        address: WHALE.address,
        presetId: WHALE.id,
        strategyId: "hyperliquid-testnet-perp-short",
        draftPolicy: { maxLeverage: 2 },
      }),
    );
    expect(res.status).toBe(400);
  });
});

describe("POST /api/execution/record", () => {
  async function buildSession() {
    const res = await buildTxPost(
      jsonRequest("/api/execution/build-tx", {
        address: WHALE.address,
        presetId: WHALE.id,
        strategyId: "hyperliquid-testnet-perp-short",
      }),
    );
    expect(res.status).toBe(200);
    return ((await res.json()) as { sessionId: string }).sessionId;
  }

  it("records a simulated execution and is idempotent", async () => {
    const sessionId = await buildSession();
    const first = await recordPost(jsonRequest("/api/execution/record", { sessionId, signature: DUMMY_SIGNATURE }));
    expect(first.status).toBe(200);
    const body = (await first.json()) as { txHash: string; verified: boolean; simulated: boolean };
    expect(body.txHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(body.verified).toBe(false);
    expect(body.simulated).toBe(true);

    const second = await recordPost(jsonRequest("/api/execution/record", { sessionId, signature: DUMMY_SIGNATURE }));
    const body2 = (await second.json()) as { idempotent?: boolean; session: { txHash: string } };
    expect(body2.idempotent).toBe(true);
    expect(body2.session.txHash).toBe(body.txHash);
  });

  it("rejects a signature that does not recover to the signer", async () => {
    const sessionId = await buildSession();
    const res = await recordPost(
      jsonRequest("/api/execution/record", { sessionId, signature: DUMMY_SIGNATURE, signer: WHALE.address }),
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toMatch(/does not recover/i);
  });

  it("validates signature length and unknown sessions", async () => {
    const bad = await recordPost(jsonRequest("/api/execution/record", { sessionId: `0x${"ab".repeat(32)}`, signature: "0x12" }));
    expect(bad.status).toBe(400);

    const missing = await recordPost(
      jsonRequest("/api/execution/record", { sessionId: `0x${"ab".repeat(32)}`, signature: DUMMY_SIGNATURE }),
    );
    expect(missing.status).toBe(404);
  });
});

describe("policy endpoints", () => {
  it("reads defaults and persists updates", async () => {
    const initial = await policyGet();
    const initialBody = (await initial.json()) as { policy: { maxLeverage: number }; storage: string };
    expect(initialBody.policy.maxLeverage).toBe(3);
    expect(initialBody.storage).toBe("memory");

    const res = await policyPut(
      jsonRequest("/api/policy", {
        maxLeverage: 2,
        maxDeltaHedgeRatio: 0.8,
        maxSlippageBps: 30,
        maxNotionalUsd: 500_000,
        minExpiryDays: 7,
        maxExpiryDays: 60,
        allowedVenues: ["derive-testnet"],
        requireStopLoss: true,
        maxOpenPositions: 3,
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; policy: { maxLeverage: number; allowedVenues: string[] } };
    expect(body.ok).toBe(true);
    expect(body.policy.maxLeverage).toBe(2);
    expect(body.policy.allowedVenues).toEqual(["derive-testnet"]);

    const reload = await policyGet();
    const reloadBody = (await reload.json()) as { policy: { maxLeverage: number } };
    expect(reloadBody.policy.maxLeverage).toBe(2);
  });

  it("rejects an inverted expiry window", async () => {
    const res = await policyPut(
      jsonRequest("/api/policy", {
        maxLeverage: 3,
        maxDeltaHedgeRatio: 1,
        maxSlippageBps: 50,
        maxNotionalUsd: 1_000_000,
        minExpiryDays: 60,
        maxExpiryDays: 30,
        allowedVenues: ["hyperliquid-testnet"],
        requireStopLoss: true,
        maxOpenPositions: 5,
      }),
    );
    expect(res.status).toBe(400);
  });
});

describe("rebalance job", () => {
  it("requires the cron secret when configured", async () => {
    process.env.CRON_SECRET = "test-secret";
    const unauthorized = await cronGet(new Request("http://localhost/api/jobs/rebalance-check"));
    expect(unauthorized.status).toBe(401);

    const authorized = await cronPost(
      new Request("http://localhost/api/jobs/rebalance-check", {
        method: "POST",
        headers: { authorization: "Bearer test-secret" },
      }),
    );
    expect(authorized.status).toBe(200);
    const body = (await authorized.json()) as { ok: boolean; checked: number; thresholdPct: number };
    expect(body.ok).toBe(true);
    expect(body.checked).toBeGreaterThanOrEqual(3);
    expect(body.thresholdPct).toBe(15);
  });

  it("stays open in demo mode without a secret", async () => {
    const res = await cronGet(new Request("http://localhost/api/jobs/rebalance-check"));
    expect(res.status).toBe(200);
  });
});

describe("sessions and health", () => {
  it("serves a seeded session by id and 404s otherwise", async () => {
    await cronGet(new Request("http://localhost/api/jobs/rebalance-check"));
    const [session] = await listSessions(1);
    expect(session).toBeDefined();

    const res = await sessionGet(new Request(`http://localhost/api/sessions/${session!.id}`), {
      params: Promise.resolve({ session: session!.id }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { session: { id: string } };
    expect(body.session.id).toBe(session!.id);

    const missing = await sessionGet(new Request("http://localhost/api/sessions/0xdeadbeef"), {
      params: Promise.resolve({ session: "0xdeadbeef" }),
    });
    expect(missing.status).toBe(404);
  });

  it("reports deterministic health", async () => {
    const res = await healthGet();
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      status: string;
      mode: string;
      checks: { llm: { status: string }; storage: { status: string } };
    };
    expect(body.status).toBe("ok");
    expect(body.mode).toBe("testnet-simulation");
    expect(body.checks.llm.status).toBe("deterministic");
    expect(body.checks.storage.status).toBe("memory");
  });
});
