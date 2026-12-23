import { NextResponse } from "next/server";
import { isLlmConfigured } from "@hedgecopilot/ai";
import { CHAIN_ID, CHAIN_NAME, ROUTER_ADDRESSES } from "@hedgecopilot/core";
import { storageMode } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function checkRpc(url: string | undefined): Promise<{ status: string; detail: string }> {
  if (!url) return { status: "deterministic", detail: "RPC_URL_TESTNET not configured" };
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }),
      signal: AbortSignal.timeout(2500),
      cache: "no-store",
    });
    if (!res.ok) return { status: "degraded", detail: `HTTP ${res.status}` };
    const json = (await res.json()) as { result?: string };
    const block = json.result ? Number(BigInt(json.result)) : null;
    return {
      status: "ok",
      detail: block !== null ? `block ${block}` : "reachable",
    };
  } catch (error) {
    return { status: "degraded", detail: error instanceof Error ? error.message : "unreachable" };
  }
}

export async function GET() {
  const rpc = await checkRpc(process.env.RPC_URL_TESTNET);
  const llm = isLlmConfigured()
    ? { status: "configured", detail: `${process.env.OPENAI_MODEL ?? "gpt-4o-mini"} via ${process.env.OPENAI_BASE_URL ?? "api.openai.com"}` }
    : { status: "deterministic", detail: "No OPENAI_API_KEY; rule-based explainer active" };
  const storage = {
    status: storageMode() === "upstash" ? "redis" : "memory",
    detail:
      storageMode() === "upstash"
        ? "Upstash Redis persistence"
        : "In-memory store (sessions reset on restart)",
  };
  const degraded = rpc.status === "degraded";
  return NextResponse.json({
    status: degraded ? "degraded" : "ok",
    service: "defi-hedging-copilot",
    version: "0.1.0",
    mode: "testnet-simulation",
    chain: { id: CHAIN_ID, name: CHAIN_NAME, routers: ROUTER_ADDRESSES },
    checks: {
      rpc,
      llm,
      storage,
      indexer: {
        status: process.env.RPC_URL_TESTNET ? "rpc+deterministic" : "deterministic",
        detail: "Deterministic LP/tick fixtures always available for credential-free judging",
      },
    },
    uptimeSeconds: Math.round(process.uptime()),
    generatedAt: new Date().toISOString(),
  });
}
