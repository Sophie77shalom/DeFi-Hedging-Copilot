import { NextResponse } from "next/server";
import {
  PRESET_WALLETS,
  buildPayoffCurve,
  computeRiskReport,
  dominantVolatileSymbol,
  rankStrategies,
  scanPortfolio,
} from "@hedgecopilot/core";
import { errorResponse, readJson } from "@/lib/http";
import { payoffSchema } from "@/lib/schemas";
import { getPolicy } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await readJson(request, payoffSchema);
    const address = body.address ?? PRESET_WALLETS[0]!.address;
    const presetId = body.presetId ?? (body.address ? undefined : PRESET_WALLETS[0]!.id);
    const policy = await getPolicy();
    const scan = await scanPortfolio(address, {
      presetId,
      mode: "mock",
    });
    const risk = computeRiskReport(scan.portfolio);
    const kind = body.kind ?? "perp-short";
    const strategies = rankStrategies({
      portfolio: scan.portfolio,
      risk,
      policy,
      marketSymbol: body.marketSymbol,
      horizonDays: body.horizonDays,
      hedgeRatio: body.hedgeRatio,
      volPct: body.volPct,
    });
    const strategy = kind === "unhedged" ? null : (strategies.find((s) => s.kind === kind) ?? null);
    const marketSymbol =
      strategy
        ? ((strategy.market.split("-")[0] ?? "ETH") as "ETH" | "BTC" | "SOL" | "ARB" | "OP" | "AVAX" | "wstETH")
        : (body.marketSymbol ??
          dominantVolatileSymbol(
            risk.deltaByAsset.map((e) => ({ symbol: e.symbol, notionalUsd: e.netDeltaUsd })),
          ));
    const curve = buildPayoffCurve({
      portfolio: scan.portfolio,
      strategy,
      risk,
      marketSymbol,
      secondaryShockPct: body.secondaryShockPct ?? 0,
    });

    return NextResponse.json({
      risk,
      portfolio: scan.portfolio,
      strategy,
      curve,
      marketSymbol,
      warnings: [
        ...scan.warnings,
        ...(kind !== "unhedged" && !strategy
          ? ["No hedgeable delta found for this portfolio; showing the unhedged curve."]
          : []),
      ],
    });
  } catch (error) {
    return errorResponse(error);
  }
}
