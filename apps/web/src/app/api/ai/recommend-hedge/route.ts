import { NextResponse } from "next/server";
import { computeRiskReport, rankStrategies, scanPortfolio } from "@hedgecopilot/core";
import { explainHedge } from "@hedgecopilot/ai";
import { errorResponse, readJson } from "@/lib/http";
import { recommendSchema } from "@/lib/schemas";
import { getPolicy } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await readJson(request, recommendSchema);
    const policy = await getPolicy();
    const scan = await scanPortfolio(body.address, {
      presetId: body.presetId,
      mode: "auto",
      rpcUrl: process.env.RPC_URL_TESTNET,
    });
    const risk = computeRiskReport(scan.portfolio);
    const strategies = rankStrategies({
      portfolio: scan.portfolio,
      risk,
      policy,
      marketSymbol: body.marketSymbol,
      horizonDays: body.horizonDays,
      hedgeRatio: body.hedgeRatio,
    });

    let explanation: { text: string; mode: "llm" | "deterministic"; model: string | null; latencyMs: number } = {
      text: "The portfolio is already delta-neutral or has no hedgeable exposure, so the copilot recommends no trade.",
      mode: "deterministic",
      model: null,
      latencyMs: 0,
    };
    if (body.explain !== false && strategies.length > 0) {
      const result = await explainHedge({
        portfolio: scan.portfolio,
        risk,
        strategies,
        policy,
      });
      explanation = {
        text: result.text,
        mode: result.mode,
        model: result.model,
        latencyMs: result.latencyMs,
      };
    }

    return NextResponse.json({
      portfolio: scan.portfolio,
      risk,
      strategies,
      policy,
      explanation,
      warnings: scan.warnings,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
