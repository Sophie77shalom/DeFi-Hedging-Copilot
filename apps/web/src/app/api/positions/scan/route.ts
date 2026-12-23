import { NextResponse } from "next/server";
import { computeRiskReport, scanPortfolio } from "@hedgecopilot/core";
import { errorResponse, readJson } from "@/lib/http";
import { scanSchema } from "@/lib/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await readJson(request, scanSchema);
    const result = await scanPortfolio(body.address, {
      presetId: body.presetId,
      mode: body.mode ?? "auto",
      rpcUrl: process.env.RPC_URL_TESTNET,
    });
    const risk = computeRiskReport(result.portfolio);
    return NextResponse.json({
      portfolio: result.portfolio,
      risk,
      warnings: result.warnings,
      indexer: result.portfolio.source === "rpc" ? "rpc+deterministic" : "deterministic",
    });
  } catch (error) {
    return errorResponse(error);
  }
}
