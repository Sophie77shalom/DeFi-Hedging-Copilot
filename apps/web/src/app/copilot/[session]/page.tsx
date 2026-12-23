import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { fmtDate, fmtPct, fmtUsd, shortAddress } from "@/lib/format";
import { getSession } from "@/lib/store";
import { PolicyChecks } from "@/components/policy-checks";
import { RiskDashboard } from "@/components/risk-dashboard";
import { SignPanel } from "@/components/sign-panel";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Hedge session — DeFi Hedging Copilot",
};

export default async function SessionPage({ params }: { params: Promise<{ session: string }> }) {
  const { session: id } = await params;
  const session = await getSession(id);
  if (!session) notFound();

  const recorded = session.status === "recorded";

  return (
    <div className="page shell">
      <div className="page-head">
        <div>
          <span className="eyebrow">
            <span className="dot dot-mint" /> Copilot session
          </span>
          <h1 className="page-title">Hedge review</h1>
          <p className="page-lead">
            Session {shortAddress(session.id, 8)} created {fmtDate(session.createdAt, true)} for{" "}
            {shortAddress(session.address, 6)}. Share this page to review the exact order, bounds and simulation.
          </p>
        </div>
        <div className="row wrap">
          <span className="badge badge-amber">Simulation only</span>
          <span className={`badge ${recorded ? "badge-mint" : "badge-cyan"}`}>{session.status}</span>
        </div>
      </div>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="card card-pad">
            <div className="card-head">
              <div>
                <h3 className="card-title">{session.strategy.market}</h3>
                <p className="card-sub">
                  {session.strategy.venueLabel} · {session.strategy.kind.replace("-", " ")} · expires{" "}
                  {fmtDate(session.strategy.expiry)}
                </p>
              </div>
              <span className="badge badge-violet">score {session.strategy.score.toFixed(0)}</span>
            </div>
            <div className="metric-grid">
              <div className="metric">
                <div className="metric-label">Notional</div>
                <div className="metric-value sm">{fmtUsd(session.strategy.notionalUsd)}</div>
                <div className="metric-sub">hedge ratio {fmtPct(session.strategy.riskReductionPct, 0)}</div>
              </div>
              <div className="metric">
                <div className="metric-label">Cost</div>
                <div className="metric-value sm">{fmtUsd(session.strategy.costUsd)}</div>
                <div className="metric-sub">{session.strategy.costBps} bps over horizon</div>
              </div>
              <div className="metric">
                <div className="metric-label">Margin / premium</div>
                <div className="metric-value sm">{fmtUsd(session.strategy.marginUsd)}</div>
                <div className="metric-sub">{session.strategy.leverage.toFixed(1)}x effective</div>
              </div>
              <div className="metric">
                <div className="metric-label">Max loss</div>
                <div className="metric-value sm">{fmtUsd(session.strategy.maxLossUsd)}</div>
                <div className="metric-sub">stop {fmtUsd(session.strategy.stopLossUsd)}</div>
              </div>
            </div>
            <div className="divider" />
            <div className="kv">
              <div className="kv-row">
                <span className="kv-key">Router</span>
                <span className="kv-val">{session.payload.to}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Chain</span>
                <span className="kv-val">
                  {session.payload.chainName} · {session.payload.chainId}
                </span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Expected order hash</span>
                <span className="kv-val">{session.payload.expectedTxHash}</span>
              </div>
              {session.txHash ? (
                <div className="kv-row">
                  <span className="kv-key">Recorded hash</span>
                  <span className="kv-val">{session.txHash}</span>
                </div>
              ) : null}
            </div>
            <div className="notes">
              <div className="note">
                <span>{session.strategy.rationale}</span>
              </div>
            </div>
          </div>

          <div className="card card-pad">
            <div className="card-head">
              <div>
                <h3 className="card-title">Policy firewall verdict</h3>
                <p className="card-sub">
                  {session.verdict.checks.filter((c) => c.passed).length} of {session.verdict.checks.length} checks passed
                  at build time.
                </p>
              </div>
              <span className={`badge ${session.verdict.ok ? "badge-mint" : "badge-red"}`}>
                {session.verdict.ok ? "Approved" : "Blocked"}
              </span>
            </div>
            <PolicyChecks verdict={session.verdict} />
          </div>

          <RiskDashboard
            portfolio={session.portfolio}
            risk={session.risk}
            title="Underlying portfolio at session creation"
          />
        </div>

        <div className="card card-pad">
          <div className="card-head">
            <div>
              <h3 className="card-title">{recorded ? "Execution recorded" : "Sign the hedge order"}</h3>
              <p className="card-sub">
                {recorded
                  ? "This session is complete. Signing again is disabled."
                  : "The payload is simulated; nothing is broadcast to mainnet."}
              </p>
            </div>
            <span className="badge badge-amber">EIP-712</span>
          </div>
          <SignPanel
            session={{
              id: session.id,
              address: session.address,
              payload: session.payload,
              status: session.status,
              txHash: session.txHash,
            }}
          />
          <div className="divider" />
          <div className="row wrap between">
            <Link className="btn btn-ghost btn-sm" href="/positions">
              Positions
            </Link>
            <Link className="btn btn-ghost btn-sm" href="/copilot">
              New hedge
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
