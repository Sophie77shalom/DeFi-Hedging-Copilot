import type { Portfolio, RiskReport } from "@hedgecopilot/core";
import { fmtDate, fmtNum, fmtPct, fmtUsd, shortAddress } from "@/lib/format";
import { RiskGauge, ScenarioStrip } from "./charts";
import type { ReactNode } from "react";

const RISK_BADGE: Record<RiskReport["riskLabel"], string> = {
  low: "badge-mint",
  moderate: "badge-cyan",
  elevated: "badge-amber",
  critical: "badge-red",
};

export function RiskDashboard({
  portfolio,
  risk,
  warnings = [],
  actions,
  title = "Portfolio snapshot",
}: {
  portfolio: Portfolio;
  risk: RiskReport;
  warnings?: string[];
  actions?: ReactNode;
  title?: string;
}) {
  const maxExposure = Math.max(...risk.deltaByAsset.map((e) => Math.abs(e.netDeltaUsd)), 1);
  const hfTone =
    risk.healthFactor === null ? "" : risk.healthFactor < 1.5 ? "tone-bad" : risk.healthFactor < 2 ? "tone-warn" : "tone-good";
  const deltaTone = Math.abs(risk.directionalRatio) > 0.35 ? "tone-warn" : "";

  return (
    <section className="card card-pad" aria-label="Portfolio risk report">
      <div className="panel-head">
        <div>
          <span className="eyebrow">{title}</span>
          <h2 className="panel-title">{portfolio.label}</h2>
          <div className="panel-addr mono">
            {shortAddress(portfolio.address, 6)} · scanned {fmtDate(portfolio.scannedAt, true)} · {portfolio.chainName}
          </div>
        </div>
        <div className="row wrap" style={{ justifyContent: "flex-end" }}>
          <span className={`badge ${portfolio.source === "rpc" ? "badge-mint" : "badge-cyan"}`}>
            {portfolio.source === "rpc" ? "RPC + indexer" : "Deterministic indexer"}
          </span>
          <span className={`badge ${RISK_BADGE[risk.riskLabel]}`}>{risk.riskLabel} risk</span>
          {actions}
        </div>
      </div>

      <div className="metric-grid">
        <div className="metric">
          <div className="metric-label">Net equity</div>
          <div className="metric-value">{fmtUsd(risk.totalEquityUsd)}</div>
          <div className="metric-sub">
            {fmtUsd(risk.totalAssetsUsd)} assets · {fmtUsd(risk.totalDebtUsd)} debt
          </div>
        </div>
        <div className="metric">
          <div className="metric-label">Net delta</div>
          <div className={`metric-value ${deltaTone}`}>{fmtUsd(risk.netDeltaUsd)}</div>
          <div className="metric-sub">{fmtPct(risk.directionalRatio * 100)} of equity is directional</div>
        </div>
        <div className="metric">
          <div className="metric-label">IL at ±30%</div>
          <div className={`metric-value ${risk.il30Pct < -2 ? "tone-warn" : ""}`}>{fmtPct(risk.il30Pct)}</div>
          <div className="metric-sub">LP vs HODL · {fmtPct(risk.lpDown30Pct)} LP value at -30%</div>
        </div>
        <div className="metric">
          <div className="metric-label">Health factor</div>
          <div className={`metric-value ${hfTone}`}>
            {risk.healthFactor === null ? "—" : fmtNum(risk.healthFactor, 2)}
          </div>
          <div className="metric-sub">
            {risk.liquidationBufferPct === null
              ? "No lending leverage"
              : `${fmtPct(risk.liquidationBufferPct)} buffer to liquidation`}
          </div>
        </div>
      </div>

      <div className="risk-grid">
        <div className="card gauge-card">
          <RiskGauge score={risk.riskScore} label={risk.riskLabel} />
          <p className="gauge-caption">
            {risk.hedgeRatioRecommended > 0
              ? `Recommended hedge ratio ${(risk.hedgeRatioRecommended * 100).toFixed(0)}% of net delta.`
              : "No directional exposure to neutralize."}
          </p>
          <ScenarioStrip scenarios={risk.scenarios} />
        </div>

        <div className="card card-pad">
          <div className="card-head">
            <div>
              <h3 className="card-title">Delta exposure by asset</h3>
              <p className="card-sub">Spot, LP and lending legs combined · USD notional</p>
            </div>
          </div>
          <div className="exposure-list">
            {risk.deltaByAsset.filter((e) => Math.abs(e.netDeltaUsd) > 1).length === 0 ? (
              <div className="empty" style={{ padding: "22px 0" }}>Delta-neutral book. Nothing to hedge.</div>
            ) : (
              risk.deltaByAsset
                .filter((e) => Math.abs(e.netDeltaUsd) > 1)
                .slice(0, 6)
                .map((e) => (
                  <div key={e.symbol} className="exposure-row">
                    <span className="exposure-sym">{e.symbol}</span>
                    <span className="exposure-track">
                      <span
                        className={`exposure-fill ${e.netDeltaUsd < 0 ? "negative" : ""}`}
                        style={{ width: `${Math.max((Math.abs(e.netDeltaUsd) / maxExposure) * 100, 2)}%` }}
                      />
                    </span>
                    <span className="exposure-val">{fmtUsd(e.netDeltaUsd)}</span>
                  </div>
                ))
            )}
          </div>
          <div className="divider" />
          <div className="kv">
            <div className="kv-row">
              <span className="kv-key">Gross exposure</span>
              <span className="kv-val">{fmtUsd(risk.grossExposureUsd)}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Top position concentration</span>
              <span className="kv-val">{fmtPct(risk.concentrationPct)}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">LP positions</span>
              <span className="kv-val">{portfolio.lps.length}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="card positions-card mt-12">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Position</th>
                <th>Type</th>
                <th>Detail</th>
                <th className="right">Value</th>
                <th className="right">Delta</th>
              </tr>
            </thead>
            <tbody>
              {risk.positions.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div className="pos-label">{p.label}</div>
                  </td>
                  <td>
                    <span className={`badge ${p.kind === "lp" ? "badge-cyan" : p.kind === "lending" ? "badge-violet" : ""}`}>
                      {p.kind}
                    </span>
                  </td>
                  <td>
                    <div className="pos-detail">{p.detail}</div>
                  </td>
                  <td className="right mono">{fmtUsd(p.valueUsd)}</td>
                  <td className="right mono">{fmtUsd(p.deltaUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {risk.notes.length > 0 ? (
        <div className="notes">
          {risk.notes.slice(0, 3).map((note) => (
            <div className="note" key={note}>
              <span>{note}</span>
            </div>
          ))}
        </div>
      ) : null}

      {warnings.length > 0 ? (
        <div className="banner banner-info mt-12">
          <span>{warnings.join(" ")}</span>
        </div>
      ) : null}
    </section>
  );
}
