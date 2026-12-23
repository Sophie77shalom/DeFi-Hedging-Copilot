import {
  DEFAULT_POLICY,
  buildHedgeTransaction,
  computeRiskReport,
  mergePolicy,
  rankStrategies,
  scanPortfolio,
  validateHedge,
  type Address,
  type HedgeStrategy,
  type HedgeTransactionPayload,
  type Policy,
  type PolicyVerdict,
  type Portfolio,
  type RiskReport,
} from "@hedgecopilot/core";

import { concatHex, keccak256, toHex } from "viem";

export type SessionStatus = "proposed" | "signed" | "recorded";

export interface HedgeSession {
  id: string;
  address: Address;
  presetId?: string;
  strategyId: string;
  strategy: HedgeStrategy;
  portfolio: Portfolio;
  risk: RiskReport;
  verdict: PolicyVerdict;
  payload: HedgeTransactionPayload;
  aiExplanation?: string;
  aiMode?: "llm" | "deterministic";
  status: SessionStatus;
  createdAt: string;
  signedAt?: string;
  recordedAt?: string;
  signature?: string;
  txHash?: string;
  demo?: boolean;
  baselineDeltaUsd: number;
  openPositionsAtBuild: number;
}

export interface RebalanceEntry {
  id: string;
  sessionId: string;
  address: Address;
  createdAt: string;
  driftPct: number;
  currentDeltaUsd: number;
  targetNotionalUsd: number;
  recommendedNotionalUsd: number;
  status: "queued" | "acknowledged";
  note: string;
}

interface MemoryStore {
  sessions: Map<string, HedgeSession>;
  sessionIndex: string[];
  rebalances: RebalanceEntry[];
  policy: Policy | null;
  seeded: boolean;
}

const MEMORY_KEY = "__hedgecopilotStore";

function memory(): MemoryStore {
  const g = globalThis as unknown as Record<string, MemoryStore | undefined>;
  if (!g[MEMORY_KEY]) {
    g[MEMORY_KEY] = {
      sessions: new Map(),
      sessionIndex: [],
      rebalances: [],
      policy: null,
      seeded: false,
    };
  }
  return g[MEMORY_KEY]!;
}

function hasUpstash(): boolean {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

async function upstash<T>(path: string, init?: RequestInit): Promise<T | null> {
  const base = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/+$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!base || !token) return null;
  try {
    const res = await fetch(`${base}/${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init?.headers ?? {}),
      },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: T };
    return json.result ?? null;
  } catch {
    return null;
  }
}

async function getJson<T>(key: string): Promise<T | null> {
  if (hasUpstash()) {
    const raw = await upstash<string>(`get/${encodeURIComponent(key)}`);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
  return null;
}

async function setJson(key: string, value: unknown): Promise<void> {
  if (hasUpstash()) {
    await upstash(`set/${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(value),
    });
  }
}

async function pushIndex(key: string, id: string): Promise<void> {
  if (hasUpstash()) {
    await upstash(`lpush/${encodeURIComponent(key)}/${encodeURIComponent(id)}`, { method: "POST" });
    await upstash(`ltrim/${encodeURIComponent(key)}/0/99`, { method: "POST" });
  }
}

async function readIndex(key: string, limit: number): Promise<string[]> {
  if (hasUpstash()) {
    const items = (await upstash<string[]>(`lrange/${encodeURIComponent(key)}/0/${Math.max(limit - 1, 0)}`)) ?? [];
    return items;
  }
  return [];
}

export function storageMode(): "upstash" | "memory" {
  return hasUpstash() ? "upstash" : "memory";
}

export async function getPolicy(): Promise<Policy> {
  const stored = await getJson<Partial<Policy>>("hc:policy");
  if (stored) return mergePolicy(stored);
  return mergePolicy(memory().policy);
}

export async function savePolicy(input: Partial<Policy>): Promise<Policy> {
  const policy = mergePolicy(input);
  if (hasUpstash()) await setJson("hc:policy", policy);
  memory().policy = policy;
  return policy;
}

export async function getSession(id: string): Promise<HedgeSession | null> {
  const normalized = id.startsWith("0x") ? id : `0x${id}`;
  const remote = await getJson<HedgeSession>(`hc:session:${normalized.toLowerCase()}`);
  if (remote) return remote;
  return memory().sessions.get(normalized.toLowerCase()) ?? null;
}

export async function createSession(session: HedgeSession): Promise<HedgeSession> {
  const key = `hc:session:${session.id.toLowerCase()}`;
  if (hasUpstash()) {
    await setJson(key, session);
    await pushIndex("hc:sessions", session.id);
  } else {
    memory().sessions.set(session.id.toLowerCase(), session);
    memory().sessionIndex.unshift(session.id);
  }
  return session;
}

export async function updateSession(id: string, patch: Partial<HedgeSession>): Promise<HedgeSession | null> {
  const existing = await getSession(id);
  if (!existing) return null;
  const updated = { ...existing, ...patch };
  const key = `hc:session:${existing.id.toLowerCase()}`;
  if (hasUpstash()) await setJson(key, updated);
  else memory().sessions.set(existing.id.toLowerCase(), updated);
  return updated;
}

export async function listSessionIds(limit = 50): Promise<string[]> {
  if (hasUpstash()) return readIndex("hc:sessions", limit);
  return memory().sessionIndex.slice(0, limit);
}

export async function listSessions(limit = 25): Promise<HedgeSession[]> {
  const ids = await listSessionIds(limit);
  const sessions = await Promise.all(ids.map((id) => getSession(id)));
  return sessions
    .filter((s): s is HedgeSession => Boolean(s))
    .filter((s) => s.status !== "proposed")
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export async function getOpenPositionsCount(address: string): Promise<number> {
  const sessions = await listSessions(50);
  return sessions.filter(
    (s) => (s.status === "signed" || s.status === "recorded") && !s.demo && s.address.toLowerCase() === address.toLowerCase(),
  ).length;
}

export async function listRebalances(limit = 25): Promise<RebalanceEntry[]> {
  const remote = await readIndex("hc:rebalances", limit);
  if (remote.length > 0) {
    const entries = await Promise.all(remote.map((id) => getJson<RebalanceEntry>(`hc:rebalance:${id}`)));
    return entries.filter((e): e is RebalanceEntry => Boolean(e));
  }
  return memory().rebalances.slice(0, limit);
}

export async function addRebalance(entry: RebalanceEntry): Promise<RebalanceEntry> {
  if (hasUpstash()) {
    await setJson(`hc:rebalance:${entry.id}`, entry);
    await pushIndex("hc:rebalances", entry.id);
  } else {
    memory().rebalances.unshift(entry);
  }
  return entry;
}

export function marketDeltaFor(strategy: HedgeStrategy, risk: RiskReport): number {
  const base = strategy.market.split("-")[0] ?? "ETH";
  if (base === "ETH") {
    return risk.deltaByAsset
      .filter((e) => e.symbol === "ETH" || e.symbol === "wstETH")
      .reduce((acc, e) => acc + Math.max(e.netDeltaUsd, 0), 0);
  }
  return Math.max(
    risk.deltaByAsset.filter((e) => e.symbol === base).reduce((acc, e) => acc + Math.max(e.netDeltaUsd, 0), 0),
    Math.abs(risk.netDeltaUsd),
  );
}

export async function ensureDemoData(): Promise<void> {
  if (memory().seeded) return;
  if (hasUpstash()) {
    const flag = await upstash<string>("get/hc:seeded");
    if (flag) {
      memory().seeded = true;
      return;
    }
  }
  memory().seeded = true;
  const existing = await listSessions(1);
  if (existing.length > 0) {
    if (hasUpstash()) await upstash("set/hc:seeded/1", { method: "POST" });
    return;
  }

  const policy = await getPolicy();
  const seeds: {
    presetId: string;
    kind: HedgeStrategy["kind"];
    ageDays: number;
    baselineFactor: number;
    queueNote?: string;
  }[] = [
    { presetId: "whale-eth-lp", kind: "perp-short", ageDays: 4, baselineFactor: 0.943 },
    { presetId: "range-trader", kind: "put-collar", ageDays: 11, baselineFactor: 0.82 },
    { presetId: "btc-treasury", kind: "perp-short", ageDays: 2, baselineFactor: 0.992 },
  ];

  for (const [index, seed] of seeds.entries()) {
    const scan = await scanPortfolio("0x8Ba1f109551bD432803012645Ac136ddd64DBA72", {
      presetId: seed.presetId,
      mode: "mock",
    });
    const portfolio = scan.portfolio;
    const risk = computeRiskReport(portfolio);
    const strategies = rankStrategies({ portfolio, risk, policy });
    const strategy = strategies.find((s) => s.kind === seed.kind);
    if (!strategy) continue;
    const nonce = BigInt(1_900_000 + index * 137);
    const payload = buildHedgeTransaction(strategy, { portfolio, risk, nonce });
    const verdict = validateHedge(strategy, { risk, policy, target: payload.to });
    const createdAt = new Date(Date.now() - seed.ageDays * 86_400_000 - index * 3_600_000).toISOString();
    const signature = keccak256(toHex(`${payload.sessionId}:demo-signature`));
    const txHash = keccak256(concatHex([payload.data, signature, toHex(nonce, { size: 32 })]));
    const session: HedgeSession = {
      id: payload.sessionId,
      address: portfolio.address,
      presetId: seed.presetId,
      strategyId: strategy.id,
      strategy,
      portfolio,
      risk,
      verdict,
      payload,
      aiExplanation: "Seeded demo hedge for the positions dashboard.",
      aiMode: "deterministic",
      status: "recorded",
      createdAt,
      signedAt: new Date(Date.parse(createdAt) + 120_000).toISOString(),
      recordedAt: new Date(Date.parse(createdAt) + 240_000).toISOString(),
      signature,
      txHash,
      demo: true,
      baselineDeltaUsd: strategy.notionalUsd * seed.baselineFactor,
      openPositionsAtBuild: 0,
    };
    await createSession(session);

    if (seed.baselineFactor < 0.9) {
      const driftPct = Math.round(((1 - seed.baselineFactor) / seed.baselineFactor) * 1000) / 10;
      await addRebalance({
        id: `rb-demo-${index}`,
        sessionId: session.id,
        address: session.address,
        createdAt: new Date(Date.parse(createdAt) + 2 * 86_400_000).toISOString(),
        driftPct,
        currentDeltaUsd: Math.round(strategy.notionalUsd),
        targetNotionalUsd: Math.round(strategy.notionalUsd),
        recommendedNotionalUsd: Math.round(strategy.notionalUsd * 1.18),
        status: "queued",
        note: `Delta drifted ${driftPct.toFixed(1)}% from the hedged baseline after a range break.`,
      });
    }
  }

  if (hasUpstash()) await upstash("set/hc:seeded/1", { method: "POST" });
}

/** Test-only reset of the in-memory store. Redis-backed state is untouched. */
export function __resetStoreForTests(): void {
  const g = globalThis as unknown as Record<string, MemoryStore | undefined>;
  g[MEMORY_KEY] = undefined;
  if (typeof process !== "undefined") {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  }
}

export { DEFAULT_POLICY };
