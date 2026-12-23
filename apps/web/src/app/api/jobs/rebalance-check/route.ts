import { NextResponse } from "next/server";
import {
  addRebalance,
  ensureDemoData,
  getPolicy,
  listRebalances,
  listSessions,
} from "@/lib/store";
import { DRIFT_THRESHOLD_PCT, evaluateDrift } from "@/lib/rebalance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(request: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization") ?? "";
  if (secret && auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await ensureDemoData();
  const [sessions, existing, policy] = await Promise.all([
    listSessions(50),
    listRebalances(100),
    getPolicy(),
  ]);
  const active = sessions.filter((s) => s.status === "recorded" || s.status === "signed");
  const queued: string[] = [];
  const items = [];

  for (const session of active) {
    const evaluation = await evaluateDrift(session, DRIFT_THRESHOLD_PCT);
    const alreadyQueued = existing.some(
      (r) => r.sessionId === session.id && r.status === "queued",
    );
    if (evaluation.needsRebalance && !alreadyQueued) {
      const recommendedNotionalUsd = Math.min(
        Math.round(session.strategy.notionalUsd * (evaluation.currentDeltaUsd / Math.max(evaluation.baselineDeltaUsd, 1))),
        policy.maxNotionalUsd,
      );
      const entry = await addRebalance({
        id: `rb-${Date.now()}-${queued.length}`,
        sessionId: session.id,
        address: session.address,
        createdAt: new Date().toISOString(),
        driftPct: evaluation.driftPct,
        currentDeltaUsd: Math.round(evaluation.currentDeltaUsd),
        targetNotionalUsd: Math.round(session.strategy.notionalUsd),
        recommendedNotionalUsd: Math.max(recommendedNotionalUsd, 0),
        status: "queued",
        note: `Delta drift ${evaluation.driftPct.toFixed(1)}% exceeds the ${DRIFT_THRESHOLD_PCT}% trigger. Re-stage the ${session.strategy.market} hedge at ${Math.round(recommendedNotionalUsd).toLocaleString()} USD.`,
      });
      queued.push(entry.id);
    }
    items.push({ ...evaluation, alreadyQueued });
  }

  return NextResponse.json({
    ok: true,
    thresholdPct: DRIFT_THRESHOLD_PCT,
    checked: active.length,
    queued: queued.length,
    rebalanceIds: queued,
    items,
    evaluatedAt: new Date().toISOString(),
  });
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
