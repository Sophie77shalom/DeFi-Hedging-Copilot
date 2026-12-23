"use client";

import { useEffect, useState } from "react";
import {
  PRESET_WALLETS,
  type HedgeStrategy,
  type PayoffCurve,
  type Portfolio,
  type RiskReport,
} from "@hedgecopilot/core";
import { fmtDate, fmtPct, fmtUsd } from "@/lib/format";
import { IlChart, PayoffChart } from "./charts";

type Kind = "unhedged" | "perp-short" | "protective-put" | "put-collar";

interface SimResponse {
  portfolio: Portfolio;
  risk: RiskReport;
  strategy: HedgeStrategy | null;
  curve: PayoffCurve;
  marketSymbol: string;
  warnings: string[];
}

const MODES: { id: Kind; label: string }[] = [
  { id: "unhedged", label: "Unhedged" },
  { id: "perp-short", label: "Perp short" },
  { id: "protective-put", label: "Protective put" },
  { id: "put-collar", label: "Put collar" },
];

export function SimulatorClient() {
  const [presetId, setPresetId] = useState(PRESET_WALLETS[0]!.id);
  const [kind, setKind] = useState<Kind>("perp-short");
  const [hedgeRatio, setHedgeRatio] = useState(100);
  const [secondaryShock, setSecondaryShock] = useState(0);
  const [horizonDays, setHorizonDays] = useState(30);
  const [data, setData] = useState<SimResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetch("/api/simulation/payoff", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        presetId,
        kind,
        hedgeRatio: hedgeRatio / 100,
        secondaryShockPct: secondaryShock,
        horizonDays,
      }),
      signal: controller.signal,
    })
      .then(async (res) => {
        const json = (await res.json()) as SimResponse & { error?: string };
        if (!res.ok) throw new Error(json.error ?? "Simulation failed");
        setData(json);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Simulation failed");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [presetId, kind, hedgeRatio, secondaryShock, horizonDays]);

  const summary = data?.curve.summary;
  const strategy = data?.strategy ?? null;
  const sampled = [-40, -20, -10, 0, 10, 20, 40]
    .map((shock) => data?.curve.points.find((p) => p.shockPct === shock))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  return (
    <div className="page shell">
      <div className="page-head">
        <div>
          <span className="eyebrow">
            <span className="dot dot-mint" /> Simulator
          </span>
          <h1 className="page-title">Stress the book before you hedge it</h1>
          <p className="page-lead">
            Credential-free payoff modeling. Choose a preset portfolio, shock the volatile leg by ±40% and compare perp
            shorts, protective puts and zero-cost-style collars on the same axes.
          </p>
        </div>
        <span className="badge badge-cyan">Deterministic · no LLM required</span>
      </div>

      <div className="sim-layout">
        <div className="card card-pad">
          <div className="control-stack">
            <div className="field">
              <label className="field-label" htmlFor="preset">
                Portfolio
              </label>
              <select id="preset" className="select" value={presetId} onChange={(e) => setPresetId(e.target.value)}>
                {PRESET_WALLETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
              <span className="field-hint">
                {PRESET_WALLETS.find((p) => p.id === presetId)?.description}
              </span>
            </div>

            <div className="field">
              <span className="field-label">Hedge structure</span>
              <div className="segmented" role="group" aria-label="Hedge structure">
                {MODES.map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    className={`seg-btn ${kind === mode.id ? "active" : ""}`}
                    onClick={() => setKind(mode.id)}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <div className="control-head">
                <span className="field-label">Hedge ratio</span>
                <span className="control-value">{hedgeRatio}% of delta</span>
              </div>
              <input
                className="range"
                type="range"
                min={25}
                max={100}
                step={5}
                value={hedgeRatio}
                onChange={(e) => setHedgeRatio(Number(e.target.value))}
                disabled={kind === "unhedged"}
                aria-label="Hedge ratio"
              />
              <span className="field-hint">Notional is capped by the active policy and the portfolio delta.</span>
            </div>

            <div className="field">
              <div className="control-head">
                <span className="field-label">Cross-asset shock</span>
                <span className="control-value">
                  {secondaryShock > 0 ? "+" : ""}
                  {secondaryShock}%
                </span>
              </div>
              <input
                className="range"
                type="range"
                min={-40}
                max={40}
                step={5}
                value={secondaryShock}
                onChange={(e) => setSecondaryShock(Number(e.target.value))}
                aria-label="Cross-asset shock"
              />
              <span className="field-hint">
                Applied to the other major (for example BTC while ETH is swept on the x-axis).
              </span>
            </div>

            <div className="field">
              <span className="field-label">Option horizon</span>
              <div className="row" style={{ gap: 8 }}>
                {[14, 30, 60].map((days) => (
                  <button
                    key={days}
                    type="button"
                    className={`seg-btn ${horizonDays === days ? "active" : ""}`}
                    style={{ flex: 1 }}
                    onClick={() => setHorizonDays(days)}
                  >
                    {days}d
                  </button>
                ))}
              </div>
            </div>

            <div className="banner banner-info">
              {data ? (
                <span>
                  {data.portfolio.lps.length} LP position(s) · {fmtUsd(data.risk.totalEquityUsd)} equity ·{" "}
                  {fmtUsd(data.risk.netDeltaUsd)} net delta
                </span>
              ) : (
                <span>Computing deterministic risk snapshot…</span>
              )}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {error ? <div className="banner banner-error">{error}</div> : null}

          <div className="card chart-card">
            <div className="chart-head">
              <div>
                <h3 className="card-title">
                  {data?.marketSymbol ?? "Portfolio"} shock · {MODES.find((m) => m.id === kind)?.label}
                </h3>
                <p className="card-sub">
                  Equity PnL in USD. Hedged curve includes premium, funding and slippage estimates.
                </p>
              </div>
              <div className="legend">
                <span className="legend-item">
                  <span className="legend-swatch" /> Hedged
                </span>
                <span className="legend-item">
                  <span className="legend-swatch dashed" /> Unhedged
                </span>
              </div>
            </div>
            {loading || !data ? (
              <div className="skeleton" style={{ height: 300 }} />
            ) : (
              <PayoffChart curve={data.curve} />
            )}
            <div className="chart-foot">
              <span>{data ? `Base equity ${fmtUsd(data.curve.baseEquityUsd)}` : "—"}</span>
              <span>{data?.warnings[0] ?? "Simulation only. Not investment advice."}</span>
            </div>
          </div>

          {summary ? (
            <div className="stat-grid" style={{ marginTop: 0 }}>
              <div className="stat">
                <div className="stat-label">Max drawdown</div>
                <div className="stat-value tone-bad">{fmtPct(summary.maxDrawdownUnhedgedPct)}</div>
                <div className="stat-sub">unhedged tail</div>
              </div>
              <div className="stat">
                <div className="stat-label">Hedged tail</div>
                <div className="stat-value tone-good">{fmtPct(summary.maxDrawdownHedgedPct)}</div>
                <div className="stat-sub">{fmtUsd(summary.worstCaseHedgedUsd)} worst PnL</div>
              </div>
              <div className="stat">
                <div className="stat-label">Protection</div>
                <div className="stat-value">{fmtPct(summary.protectionRatio * 100, 0)}</div>
                <div className="stat-sub">of tail loss removed</div>
              </div>
              <div className="stat">
                <div className="stat-label">Hedge cost</div>
                <div className="stat-value">{fmtUsd(summary.hedgeCostUsd)}</div>
                <div className="stat-sub">
                  {summary.breakevenShockPct === null ? "no breakeven" : `BE shock ${fmtPct(summary.breakevenShockPct)}`}
                </div>
              </div>
            </div>
          ) : null}

          <div className="grid-2">
            <div className="card card-pad">
              <div className="card-head">
                <div>
                  <h3 className="card-title">Concentrated-liquidity IL</h3>
                  <p className="card-sub">LP value versus holding the same tokens</p>
                </div>
                <span className="badge badge-red">{data ? fmtPct(data.risk.il30Pct) : "—"} @30%</span>
              </div>
              {data && data.portfolio.lps.length > 0 ? (
                <IlChart curve={data.curve} />
              ) : (
                <div className="empty">This book has no LP positions.</div>
              )}
            </div>

            <div className="card card-pad">
              <div className="card-head">
                <div>
                  <h3 className="card-title">Selected route</h3>
                  <p className="card-sub">{strategy ? `${strategy.venueLabel} · ${strategy.market}` : "No hedge selected"}</p>
                </div>
                {strategy ? <span className="badge badge-mint">{fmtPct(strategy.riskReductionPct, 0)} risk cut</span> : null}
              </div>
              {strategy ? (
                <div className="kv">
                  <div className="kv-row">
                    <span className="kv-key">Notional</span>
                    <span className="kv-val">{fmtUsd(strategy.notionalUsd)}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Margin / premium</span>
                    <span className="kv-val">{fmtUsd(strategy.marginUsd)}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Cost</span>
                    <span className="kv-val">
                      {fmtUsd(strategy.costUsd)} · {strategy.costBps} bps
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Stop / strike</span>
                    <span className="kv-val">
                      {fmtUsd(strategy.stopLossUsd)}
                      {strategy.strikeUsd ? ` / ${fmtUsd(strategy.strikeUsd)}` : ""}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Expiry</span>
                    <span className="kv-val">{fmtDate(strategy.expiry)}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Slippage bound</span>
                    <span className="kv-val">{strategy.slippageBps} bps</span>
                  </div>
                </div>
              ) : (
                <div className="empty">
                  Unhedged exposure. Deploying zero capital means zero protection.
                </div>
              )}
            </div>
          </div>

          {sampled.length > 0 ? (
            <div className="card positions-card">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Shock</th>
                      <th className="right">Unhedged PnL</th>
                      <th className="right">Hedged PnL</th>
                      <th className="right">Hedge PnL</th>
                      <th className="right">IL vs HODL</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sampled.map((point) => (
                      <tr key={point.shockPct}>
                        <td className="mono">
                          {point.shockPct > 0 ? "+" : ""}
                          {point.shockPct}%
                        </td>
                        <td className={`right mono ${point.unhedgedUsd < 0 ? "tone-bad" : "tone-good"}`}>
                          {fmtUsd(point.unhedgedUsd)}
                        </td>
                        <td className={`right mono ${point.hedgedUsd < 0 ? "tone-bad" : "tone-good"}`}>
                          {fmtUsd(point.hedgedUsd)}
                        </td>
                        <td className="right mono">{fmtUsd(point.hedgePnlUsd)}</td>
                        <td className="right mono">{fmtPct(point.ilPct, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
