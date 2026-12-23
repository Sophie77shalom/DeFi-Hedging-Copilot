import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_POLICY, PRESET_WALLETS } from "@hedgecopilot/core";
import {
  __resetStoreForTests,
  ensureDemoData,
  getOpenPositionsCount,
  getPolicy,
  getSession,
  listRebalances,
  listSessions,
  savePolicy,
  storageMode,
  updateSession,
} from "@/lib/store";

const WHALE = PRESET_WALLETS[0]!.address;

beforeEach(() => {
  __resetStoreForTests();
});

describe("storage mode", () => {
  it("defaults to memory without Upstash credentials", () => {
    expect(storageMode()).toBe("memory");
  });
});

describe("policy persistence", () => {
  it("returns the default policy initially", async () => {
    const policy = await getPolicy();
    expect(policy).toEqual(DEFAULT_POLICY);
  });

  it("merges and persists policy patches", async () => {
    const saved = await savePolicy({ maxLeverage: 2, allowedVenues: ["derive-testnet"] });
    expect(saved.maxLeverage).toBe(2);
    expect(saved.allowedVenues).toEqual(["derive-testnet"]);
    const reloaded = await getPolicy();
    expect(reloaded.maxLeverage).toBe(2);
    expect(reloaded.allowedVenues).toEqual(["derive-testnet"]);
    expect(reloaded.maxSlippageBps).toBe(DEFAULT_POLICY.maxSlippageBps);
  });

  it("keeps defaults when an empty venue list is saved", async () => {
    await savePolicy({ allowedVenues: [] });
    expect((await getPolicy()).allowedVenues).toEqual(DEFAULT_POLICY.allowedVenues);
  });
});

describe("demo seeding", () => {
  it("seeds three recorded demo hedges once", async () => {
    await ensureDemoData();
    await ensureDemoData();
    const sessions = await listSessions(50);
    expect(sessions).toHaveLength(3);
    expect(sessions.every((s) => s.demo && s.status === "recorded")).toBe(true);
    expect(sessions.every((s) => s.verdict.ok)).toBe(true);
    expect(new Set(sessions.map((s) => s.strategy.market)).size).toBe(3);
    for (const session of sessions) {
      expect(session.payload.sessionId).toBe(session.id);
      expect(session.payload.data.startsWith("0x")).toBe(true);
      expect(session.txHash).toMatch(/^0x[0-9a-f]{64}$/);
    }
  });

  it("orders sessions newest first", async () => {
    await ensureDemoData();
    const sessions = await listSessions(50);
    const times = sessions.map((s) => Date.parse(s.createdAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });

  it("queues a rebalance entry for the drifted demo", async () => {
    await ensureDemoData();
    const rebalances = await listRebalances(50);
    expect(rebalances.length).toBeGreaterThanOrEqual(1);
    const queued = rebalances.filter((r) => r.status === "queued");
    expect(queued.length).toBeGreaterThanOrEqual(1);
    expect(queued[0]!.driftPct).toBeGreaterThan(0);
    expect(queued[0]!.recommendedNotionalUsd).toBeGreaterThan(0);
  });

  it("excludes demo sessions from the open-position count", async () => {
    await ensureDemoData();
    expect(await getOpenPositionsCount(WHALE)).toBe(0);
    expect(await getOpenPositionsCount("0x0000000000000000000000000000000000000009")).toBe(0);
  });
});

describe("session operations", () => {
  it("looks up sessions with or without the 0x prefix", async () => {
    await ensureDemoData();
    const [session] = await listSessions(1);
    expect(session).toBeDefined();
    const direct = await getSession(session!.id);
    const unpadded = await getSession(session!.id.slice(2));
    expect(direct?.id).toBe(session!.id);
    expect(unpadded?.id).toBe(session!.id);
    expect(await getSession("0xdeadbeef")).toBeNull();
  });

  it("patches session state", async () => {
    await ensureDemoData();
    const [session] = await listSessions(1);
    const updated = await updateSession(session!.id, { status: "signed" });
    expect(updated?.status).toBe("signed");
    expect((await getSession(session!.id))?.status).toBe("signed");
    expect(await updateSession("0xdeadbeef", { status: "signed" })).toBeNull();
  });

  it("hides proposed sessions from the list", async () => {
    await ensureDemoData();
    const [session] = await listSessions(1);
    await updateSession(session!.id, { status: "proposed" });
    const listed = await listSessions(50);
    expect(listed.some((s) => s.id === session!.id)).toBe(false);
  });
});
