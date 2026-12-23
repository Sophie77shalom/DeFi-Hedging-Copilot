import { NextResponse } from "next/server";
import {
  buildHedgeTransaction,
  computeRiskReport,
  mergePolicy,
  rankStrategies,
  scanPortfolio,
  validateHedge,
} from "@hedgecopilot/core";
import { errorResponse, readJson } from "@/lib/http";
import { buildTxSchema } from "@/lib/schemas";
import {
  createSession,
  getOpenPositionsCount,
  getPolicy,
  marketDeltaFor,
  type HedgeSession,
} from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await readJson(request, buildTxSchema);
    if (body.draftPolicy && !body.dryRun) {
      return NextResponse.json(
        { error: "Draft policies are only accepted for dry runs. Save the policy before signing." },
        { status: 400 },
      );
    }

    const policy =
      body.dryRun && body.draftPolicy ? mergePolicy(body.draftPolicy) : await getPolicy();
    const scan = await scanPortfolio(body.address, {
      presetId: body.presetId,
      mode: "auto",
      rpcUrl: process.env.RPC_URL_TESTNET,
    });
    const portfolio = scan.portfolio;
    const risk = computeRiskReport(portfolio);
    const strategies = rankStrategies({
      portfolio,
      risk,
      policy,
      marketSymbol: body.marketSymbol,
      horizonDays: body.horizonDays,
      hedgeRatio: body.hedgeRatio,
      volPct: body.volPct,
    });
    const strategy = strategies.find((s) => s.id === body.strategyId);
    if (!strategy) {
      return NextResponse.json(
        {
          error: "Unknown or no-longer-valid strategy for this portfolio",
          availableStrategies: strategies.map((s) => s.id),
        },
        { status: 404 },
      );
    }

    const payload = buildHedgeTransaction(strategy, { portfolio, risk });
    const openPositionsCount = await getOpenPositionsCount(portfolio.address);
    const verdict = validateHedge(strategy, {
      risk,
      policy,
      target: payload.to,
      openPositionsCount,
    });

    if (!verdict.ok) {
      return NextResponse.json(
        {
          ok: false,
          verdict,
          strategy,
          simulation: payload.simulation,
          error: "Policy firewall rejected this hedge",
        },
        { status: 422 },
      );
    }

    if (body.dryRun) {
      return NextResponse.json({
        ok: true,
        verdict,
        strategy,
        preview: {
          to: payload.to,
          data: payload.data,
          typedData: payload.typedData,
          simulation: payload.simulation,
        },
      });
    }

    const session: HedgeSession = {
      id: payload.sessionId,
      address: portfolio.address,
      ...(body.presetId ? { presetId: body.presetId } : {}),
      strategyId: strategy.id,
      strategy,
      portfolio,
      risk,
      verdict,
      payload,
      status: "proposed",
      createdAt: new Date().toISOString(),
      baselineDeltaUsd: marketDeltaFor(strategy, risk),
      openPositionsAtBuild: openPositionsCount,
    };
    await createSession(session);

    return NextResponse.json({
      ok: true,
      sessionId: session.id,
      session,
      verdict,
      payload,
      warnings: scan.warnings,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
