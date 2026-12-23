import Link from "next/link";
import type { Metadata } from "next";
import { DRIFT_THRESHOLD_PCT, evaluateDrift } from "@/lib/rebalance";
import { fmtDate, fmtUsd, shortAddress, timeAgo } from "@/lib/format";
import { ensureDemoData, listRebalances, listSessions, storageMode } from "@/lib/store";
import { RebalanceButton } from "@/components/rebalance-button";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Positions — DeFi Hedging Copilot",
  description: "Active hedges, live delta drift and rebalance history.",
};

export default async function PositionsPage() {
  await ensureDemoData();
  const [sessions, rebalances] = await Promise.all([listSessions(50), listRebalances(25)]);
  const active = sessions.filter((s) => s.status === "signed" || s.status === "recorded");
  const evaluations = await Promise.all(active.map((s) => evaluateDrift(s, DRIFT_THRESHOLD_PCT)));
  const driftById = new Map(evaluations.map((e) => [e.sessionId, e]));
  const queued = rebalances.filter((r) => r.status === "queued");

  const totalNotional = active.reduce((acc, s) => acc + s.strategy.notionalUsd, 0);
  const totalDelta = evaluations.reduce((acc, e) => acc + e.currentDeltaUsd, 0);
  const drifting = evaluations.filter((e) => e.needsRebalance).length;
  const coverage = active.length > 0 ? ((active.length - drifting) / active.length) * 100 : 0;

  return (
    <div className="page shell">
      <div className="page-head">
        <div>
          <span className="eyebrow">
            <span className="dot dot-mint" /> Hedge book
          </span>
          <h1 className="page-title">Positions &amp; drift</h1>
          <p className="page-lead">
            Every signed order is re-indexed against the live portfolio so you can see whether the hedge still covers
            the delta it was staged for. Drift above {DRIFT_THRESHOLD_PCT}% queues a re-staged hedge automatically.
          </p>
        </div>
        <div className="row wrap" style={{ alignItems: "center" }}>
          <span className={`badge ${storageMode() === "upstash" ? "badge-mint" : "badge-cyan"}`}>
            {storageMode() === "upstash" ? "Upstash persistence" : "In-memory persistence"}
          </span>
          <RebalanceButton thresholdPct={DRIFT_THRESHOLD_PCT} />
        </div>
      </div>

      <div className="stat-grid">
        <div className="stat">
          <div className="stat-label">Active hedges</div>
          <div className="stat-value">{active.length}</div>
          <div className="stat-sub">{fmtUsd(totalNotional, { compact: true })} notional staged</div>
        </div>
        <div className="stat">
          <div className="stat-label">Current delta</div>
          <div className="stat-value">{fmtUsd(totalDelta, { compact: true })}</div>
          <div className="stat-sub">re-indexed from deterministic prices</div>
        </div>
        <div className="stat">
          <div className="stat-label">Drift breaches</div>
          <div className={`stat-value ${drifting > 0 ? "tone-warn" : "tone-good"}`}>{drifting}</div>
          <div className="stat-sub">trigger at &gt; {DRIFT_THRESHOLD_PCT}% vs baseline</div>
        </div>
        <div className="stat">
          <div className="stat-label">Coverage</div>
          <div className="stat-value">{coverage.toFixed(0)}%</div>
          <div className="stat-sub">
            {queued.length} queued rebalance{queued.length === 1 ? "" : "s"}
          </div>
        </div>
      </div>

      <div className="card positions-card">
        <div className="card-head" style={{ padding: "16px 18px 0" }}>
          <div>
            <h3 className="card-title">Active hedges</h3>
            <p className="card-sub">
              Seeded demo positions are labelled; real sessions appear here as soon as a signature is recorded.
            </p>
          </div>
          <Link className="btn btn-ghost btn-sm" href="/copilot">
            Stage a hedge
          </Link>
        </div>
        <div className="table-wrap">
          {active.length === 0 ? (
            <div className="empty">
              No hedges recorded yet.{" "}
              <Link className="link-mint" href="/copilot">
                Run the 60-second copilot flow
              </Link>{" "}
              to stage your first order.
            </div>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Market</th>
                  <th>Owner</th>
                  <th>Notional</th>
                  <th>Delta baseline → now</th>
                  <th>Drift</th>
                  <th>Status</th>
                  <th>Opened</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {active.map((session) => {
                  const drift = driftById.get(session.id);
                  const driftPct = drift?.driftPct ?? 0;
                  const needs = drift?.needsRebalance ?? false;
                  const width = Math.min(100, Math.round((driftPct / DRIFT_THRESHOLD_PCT) * 100));
                  return (
                    <tr key={session.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{session.strategy.market}</div>
                        <div className="dim" style={{ fontSize: 10.5 }}>
                          {session.strategy.venueLabel} · {session.strategy.kind.replace("-", " ")}
                        </div>
                      </td>
                      <td>
                        <div className="mono" style={{ fontSize: 11 }}>{shortAddress(session.address)}</div>
                        {session.demo ? <span className="badge badge-cyan" style={{ marginTop: 4 }}>demo</span> : null}
                      </td>
                      <td className="mono">{fmtUsd(session.strategy.notionalUsd, { compact: true })}</td>
                      <td className="mono" style={{ fontSize: 11 }}>
                        {fmtUsd(drift?.baselineDeltaUsd ?? session.baselineDeltaUsd, { compact: true })} →{" "}
                        {fmtUsd(drift?.currentDeltaUsd ?? session.baselineDeltaUsd, { compact: true })}
                      </td>
                      <td>
                        <div className="drift-cell">
                          <div className="drift-top">
                            <span className="mono">{driftPct.toFixed(1)}%</span>
                            <span className={needs ? "tone-warn" : "muted"}>{needs ? "rebalance" : "in band"}</span>
                          </div>
                          <div className="drift-track">
                            <div className={`drift-fill ${needs ? "warn" : ""}`} style={{ width: `${Math.max(width, 3)}%` }} />
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${session.status === "recorded" ? "badge-mint" : "badge-amber"}`}>
                          {session.status}
                        </span>
                      </td>
                      <td className="dim" style={{ fontSize: 11 }}>{fmtDate(session.createdAt)}</td>
                      <td>
                        <Link className="link-mint" style={{ fontSize: 11.5 }} href={`/copilot/${session.id}`}>
                          Review →
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="card card-pad mt-16">
        <div className="card-head">
          <div>
            <h3 className="card-title">Rebalance history</h3>
            <p className="card-sub">
              Queued by the drift monitor (GET /api/jobs/rebalance-check). Each entry stores the exact notional the
              copilot would re-stage.
            </p>
          </div>
          <span className="badge badge-violet">{rebalances.length} entries</span>
        </div>
        {rebalances.length === 0 ? (
          <div className="empty">No drift events yet. Run a rebalance check after recording a hedge.</div>
        ) : (
          <div className="rebalance-list">
            {rebalances.map((entry) => (
              <div key={entry.id} className="rebalance-row">
                <div>
                  <div className="rebalance-title">
                    {fmtUsd(entry.targetNotionalUsd, { compact: true })} → {fmtUsd(entry.recommendedNotionalUsd, { compact: true })}{" "}
                    on {shortAddress(entry.sessionId, 6)}
                  </div>
                  <div className="rebalance-note">{entry.note}</div>
                  <div className="rebalance-note dim">
                    drift {entry.driftPct.toFixed(1)}% · created {timeAgo(entry.createdAt)}
                  </div>
                </div>
                <div className="row wrap" style={{ justifyContent: "flex-end" }}>
                  <span className={`badge ${entry.status === "queued" ? "badge-amber" : "badge-cyan"}`}>{entry.status}</span>
                  <Link className="btn btn-ghost btn-sm" href={`/copilot/${entry.sessionId}`}>
                    Re-stage
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
