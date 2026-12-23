"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  PRESET_WALLETS,
  type HedgeStrategy,
  type HedgeTransactionPayload,
  type PayoffCurve,
  type Policy,
  type PolicyVerdict,
  type Portfolio,
  type RiskReport,
  type SimulationResult,
} from "@hedgecopilot/core";
import { fmtDate, fmtPct, fmtUsd, shortAddress } from "@/lib/format";
import { RiskDashboard } from "./risk-dashboard";
import { ScannerForm } from "./scanner-form";
import { PayoffChart } from "./charts";
import { PolicyChecks } from "./policy-checks";
import { SignPanel, type RecordedExecution } from "./sign-panel";

interface RecommendationResponse {
  portfolio: Portfolio;
  risk: RiskReport;
  strategies: HedgeStrategy[];
  policy: Policy;
  explanation: { text: string; mode: "llm" | "deterministic"; model: string | null; latencyMs: number };
  warnings: string[];
}

interface PayoffResponse {
  strategy: HedgeStrategy | null;
  curve: PayoffCurve;
  warnings: string[];
}

interface BuildState {
  ok?: boolean;
  sessionId?: string;
  session?: {
    id: string;
    address: string;
    payload: HedgeTransactionPayload;
    status: string;
    txHash?: string;
    strategy: HedgeStrategy;
    risk: RiskReport;
  };
  verdict?: PolicyVerdict;
  strategy?: HedgeStrategy;
  payload?: HedgeTransactionPayload;
  simulation?: SimulationResult;
  error?: string;
}

const KIND_LABEL: Record<HedgeStrategy["kind"], string> = {
  "perp-short": "Perp short",
  "protective-put": "Protective put",
  "put-collar": "Put collar",
};

const STEPS = [
  { title: "Scan", sub: "Index exposure" },
  { title: "Compare", sub: "Rank hedges" },
  { title: "Simulate", sub: "Stress the payoff" },
  { title: "Sign", sub: "Policy-checked payload" },
];

export function CopilotFlow() {
  const searchParams = useSearchParams();
  const initialized = useRef(false);

  const [step, setStep] = useState(1);
  const [maxStep, setMaxStep] = useState(1);
  const [scanning, setScanning] = useState(false);
  const [rec, setRec] = useState<RecommendationResponse | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [lastScan, setLastScan] = useState<{ address: string; presetId?: string }>({
    address: PRESET_WALLETS[0]!.address,
    presetId: PRESET_WALLETS[0]!.id,
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [payoff, setPayoff] = useState<PayoffResponse | null>(null);
  const [payoffError, setPayoffError] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  const [build, setBuild] = useState<BuildState | null>(null);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [recorded, setRecorded] = useState<RecordedExecution | null>(null);

  const selected = rec?.strategies.find((s) => s.id === selectedId) ?? null;

  async function scan(address: string, presetId?: string) {
    setScanning(true);
    setScanError(null);
    setRec(null);
    setPayoff(null);
    setBuild(null);
    setRecorded(null);
    setSelectedId(null);
    setStep(1);
    setMaxStep(1);
    setLastScan({ address, presetId });
    try {
      const res = await fetch("/api/ai/recommend-hedge", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address, presetId, explain: true }),
      });
      const data = (await res.json()) as RecommendationResponse & { error?: string; issues?: { message: string }[] };
      if (!res.ok) {
        throw new Error(data.error ?? data.issues?.[0]?.message ?? "Scan failed");
      }
      setRec(data);
      setSelectedId(data.strategies[0]?.id ?? null);
    } catch (error) {
      setScanError(error instanceof Error ? error.message : "Scan failed");
    } finally {
      setScanning(false);
    }
  }

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    const address = searchParams.get("address");
    const preset = searchParams.get("preset");
    if (address) void scan(address, preset ?? undefined);
    else void scan(PRESET_WALLETS[0]!.address, preset ?? PRESET_WALLETS[0]!.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (step !== 3 || !rec || !selected) return;
    let cancelled = false;
    setSimulating(true);
    setPayoffError(null);
    const market = selected.market.split("-")[0] ?? "ETH";
    fetch("/api/simulation/payoff", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        address: rec.portfolio.address,
        presetId: lastScan.presetId,
        kind: selected.kind,
        marketSymbol: market,
      }),
    })
      .then(async (res) => {
        const data = (await res.json()) as PayoffResponse & { error?: string };
        if (!res.ok) throw new Error(data.error ?? "Simulation failed");
        if (!cancelled) setPayoff(data);
      })
      .catch((error: unknown) => {
        if (!cancelled) setPayoffError(error instanceof Error ? error.message : "Simulation failed");
      })
      .finally(() => {
        if (!cancelled) setSimulating(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, selectedId]);

  async function buildTransaction() {
    if (!rec || !selected) return;
    setBuilding(true);
    setBuildError(null);
    setBuild(null);
    setRecorded(null);
    try {
      const res = await fetch("/api/execution/build-tx", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          address: rec.portfolio.address,
          presetId: lastScan.presetId,
          strategyId: selected.id,
        }),
      });
      const data = (await res.json()) as BuildState;
      setBuild(data);
      setStep(4);
      setMaxStep(4);
      if (!res.ok) setBuildError(data.error ?? "Policy firewall rejected this order");
    } catch (error) {
      setBuildError(error instanceof Error ? error.message : "Could not build transaction");
    } finally {
      setBuilding(false);
    }
  }

  function goto(next: number) {
    if (next > maxStep) return;
    setStep(next);
  }

  function advance(next: number) {
    setStep(next);
    setMaxStep((m) => Math.max(m, next));
  }

  const paragraphs = rec?.explanation.text.split(/\n{2,}/).filter(Boolean) ?? [];

  return (
    <div className="page shell">
      <div className="page-head">
        <div>
          <span className="eyebrow">
            <span className="dot dot-mint" /> Copilot
          </span>
          <h1 className="page-title">Hedge in four bounded steps</h1>
          <p className="page-lead">
            Scan a wallet, compare policy-approved strategies, stress the payoff curve and sign an EIP-712 order without
            surrendering custody. Every number is computed before your wallet ever opens.
          </p>
        </div>
        <span className="badge badge-amber">Simulation mode</span>
      </div>

      <div className="stepper" role="tablist" aria-label="Hedge workflow steps">
        {STEPS.map((item, index) => {
          const number = index + 1;
          const disabled = number > maxStep;
          return (
            <button
              key={item.title}
              className={`step ${step === number ? "active" : ""} ${number < step ? "done" : ""}`}
              onClick={() => goto(number)}
              disabled={disabled}
              role="tab"
              aria-selected={step === number}
            >
              <span className="step-index">{number < step ? "✓" : number}</span>
              <span className="step-label">
                {item.title}
                <small>{item.sub}</small>
              </span>
            </button>
          );
        })}
      </div>

      {scanError ? <div className="banner banner-error mb-16">{scanError}</div> : null}

      {step === 1 ? (
        <>
          <div className="grid-2">
            <div className="card card-pad">
              <div className="card-head">
                <div>
                  <h3 className="card-title">Scan a portfolio</h3>
                  <p className="card-sub">
                    Paste any public address or load a judge preset. Wallets fall back to a deterministic on-chain-style
                    index when no RPC is configured.
                  </p>
                </div>
              </div>
              <ScannerForm onScan={scan} loading={scanning} initialPresetId={lastScan.presetId} />
              <div className="banner banner-info mt-16">
                Read-only scan. No signature and no wallet connection is required to model the portfolio.
              </div>
            </div>

            <div className="card card-pad">
              <span className="eyebrow">How the copilot decides</span>
              <div className="kv mt-12">
                <div className="kv-row">
                  <span className="kv-key">01 · Indexer</span>
                  <span className="kv-val">wallet + LP ticks + Aave debt</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">02 · Risk engine</span>
                  <span className="kv-val">delta, v3 IL curve, health factor</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">03 · Policy firewall</span>
                  <span className="kv-val">hedge ratio, leverage, slippage caps</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">04 · Execution</span>
                  <span className="kv-val">unsigned EIP-712 / router calldata</span>
                </div>
              </div>
              <div className="divider" />
              <div className="notes" style={{ marginTop: 0 }}>
                <div className="note">
                  <span>
                    The LLM only writes the explanation. Strategy sizing is deterministic and re-validated server-side on
                    every build request.
                  </span>
                </div>
              </div>
            </div>
          </div>

          {scanning && !rec ? (
            <div className="card card-pad mt-16">
              <div className="skeleton" style={{ height: 22, width: "36%" }} />
              <div className="skeleton mt-16" style={{ height: 74 }} />
              <div className="skeleton mt-12" style={{ height: 230 }} />
            </div>
          ) : null}

          {rec ? (
            <div className="mt-16">
              <RiskDashboard
                portfolio={rec.portfolio}
                risk={rec.risk}
                warnings={rec.warnings}
                actions={
                  rec.strategies.length > 0 ? (
                    <button className="btn btn-primary btn-sm" onClick={() => advance(2)}>
                      Compare {rec.strategies.length} hedges →
                    </button>
                  ) : (
                    <Link className="btn btn-ghost btn-sm" href="/simulator">
                      Stress test anyway
                    </Link>
                  )
                }
              />
              {rec.strategies.length === 0 ? (
                <div className="banner banner-mint mt-16">
                  This book is already delta-neutral or has no hedgeable exposure. The copilot will not manufacture a
                  trade.
                </div>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}

      {step === 2 && rec ? (
        <>
          <div className="section-head">
            <div>
              <span className="eyebrow">Step 2 · Strategy comparison</span>
              <h2 className="section-title" style={{ marginTop: 9 }}>
                Ranked against policy and cost
              </h2>
              <p className="section-sub">
                {fmtUsd(rec.risk.netDeltaUsd)} net delta · hedge notional is capped at{" "}
                {(rec.policy.maxDeltaHedgeRatio * 100).toFixed(0)}% of exposure
              </p>
            </div>
            <span className="badge badge-cyan">{rec.strategies.length} candidate routes</span>
          </div>

          <div className="strategy-layout">
            <div className="strategy-list">
              {rec.strategies.map((strategy, index) => (
                <button
                  type="button"
                  key={strategy.id}
                  className={`strategy-card ${selectedId === strategy.id ? "selected" : ""}`}
                  onClick={() => setSelectedId(strategy.id)}
                  aria-pressed={selectedId === strategy.id}
                >
                  <div className="strategy-top">
                    <div className="strategy-id">
                      <span className="strategy-rank">{String(index + 1).padStart(2, "0")}</span>
                      <div>
                        <div className="strategy-name">
                          {KIND_LABEL[strategy.kind]} · {strategy.venueLabel}
                        </div>
                        <div className="strategy-sub">
                          {strategy.market} · expires {fmtDate(strategy.expiry)} · {strategy.complexity} complexity
                        </div>
                      </div>
                    </div>
                    <div className="strategy-score">
                      <div className="num">{strategy.score.toFixed(0)}</div>
                      <div className="lbl">score</div>
                    </div>
                  </div>
                  <div className="strategy-meta">
                    <div>
                      <div className="lbl">Notional</div>
                      <div className="val">{fmtUsd(strategy.notionalUsd)}</div>
                    </div>
                    <div>
                      <div className="lbl">Cost ({strategy.costBps} bps)</div>
                      <div className="val">{fmtUsd(strategy.costUsd)}</div>
                    </div>
                    <div>
                      <div className="lbl">{strategy.kind === "perp-short" ? "Leverage" : "Strike"}</div>
                      <div className="val">
                        {strategy.kind === "perp-short"
                          ? `${strategy.leverage.toFixed(1)}x`
                          : fmtUsd(strategy.strikeUsd ?? strategy.entryPriceUsd)}
                      </div>
                    </div>
                    <div>
                      <div className="lbl">Max loss</div>
                      <div className="val">{fmtUsd(strategy.maxLossUsd)}</div>
                    </div>
                  </div>
                  <div className="row wrap mt-12" style={{ gap: 6 }}>
                    <span className="tag">risk cut {strategy.riskReductionPct.toFixed(0)}%</span>
                    <span className="tag">slippage {strategy.slippageBps} bps</span>
                    {strategy.kind === "perp-short" ? (
                      <span className="tag">funding {strategy.estFundingAprPct.toFixed(1)}% APR</span>
                    ) : (
                      <span className="tag">
                        premium {strategy.premiumUsd < 0 ? `credit ${fmtUsd(-strategy.premiumUsd)}` : fmtUsd(strategy.premiumUsd)}
                      </span>
                    )}
                    <span className="tag">stop {fmtUsd(strategy.stopLossUsd)}</span>
                  </div>
                  <p className="strategy-rationale">{strategy.rationale}</p>
                </button>
              ))}
            </div>

            <aside className="card card-pad ai-panel">
              <div className="ai-head">
                <span className="eyebrow">AI synthesizer</span>
                <span className={`badge ${rec.explanation.mode === "llm" ? "badge-violet" : "badge-cyan"}`}>
                  {rec.explanation.mode === "llm" ? (rec.explanation.model ?? "LLM") : "Deterministic"}
                </span>
              </div>
              <div className="ai-text">
                {paragraphs.map((paragraph, index) => (
                  <p key={index}>{paragraph}</p>
                ))}
              </div>
              <div className="ai-foot">
                Explanations are sanitized. Token names and portfolio text are stripped of control characters and
                instruction-style content before they enter any model prompt. Policy caps are enforced regardless of what
                the model says.
              </div>
            </aside>
          </div>

          <div className="between mt-16">
            <button className="btn btn-ghost" onClick={() => goto(1)}>
              ← Back to scan
            </button>
            <button className="btn btn-primary" disabled={!selected} onClick={() => advance(3)}>
              Simulate selected hedge →
            </button>
          </div>
        </>
      ) : null}

      {step === 3 && rec && selected ? (
        <>
          <div className="section-head">
            <div>
              <span className="eyebrow">Step 3 · Payoff simulation</span>
              <h2 className="section-title" style={{ marginTop: 9 }}>
                Stress the hedge before signing it
              </h2>
              <p className="section-sub">
                Sweeping {selected.market.split("-")[0]} spot ±40%. The hedged line includes the estimated hedge cost.
              </p>
            </div>
            <div className="row wrap">
              <span className="badge badge-mint">{KIND_LABEL[selected.kind]}</span>
              <span className="badge">{selected.venueLabel}</span>
            </div>
          </div>

          {payoffError ? <div className="banner banner-error mb-16">{payoffError}</div> : null}

          <div className="card chart-card">
            <div className="chart-head">
              <div>
                <h3 className="card-title">Portfolio PnL across price shocks</h3>
                <p className="card-sub">USD equity change relative to the current book</p>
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
            {simulating && !payoff ? (
              <div className="skeleton" style={{ height: 300 }} />
            ) : payoff ? (
              <PayoffChart curve={payoff.curve} />
            ) : null}
            <div className="chart-foot">
              <span>Hover the plot for shock-level detail.</span>
              <span>
                Hedge cost {fmtUsd(payoff?.curve.summary.hedgeCostUsd ?? selected.costUsd)} ·
                stop {fmtUsd(selected.stopLossUsd)}
              </span>
            </div>
          </div>

          {payoff ? (
            <div className="stat-grid">
              <div className="stat">
                <div className="stat-label">Protection</div>
                <div className="stat-value tone-good">{fmtPct(payoff.curve.summary.protectionRatio * 100, 0)}</div>
                <div className="stat-sub">of worst-case loss removed</div>
              </div>
              <div className="stat">
                <div className="stat-label">Worst case unhedged</div>
                <div className="stat-value">{fmtPct(payoff.curve.summary.maxDrawdownUnhedgedPct)}</div>
                <div className="stat-sub">{fmtUsd(payoff.curve.summary.worstCaseUnhedgedUsd)} at the tail</div>
              </div>
              <div className="stat">
                <div className="stat-label">Worst case hedged</div>
                <div className="stat-value">{fmtPct(payoff.curve.summary.maxDrawdownHedgedPct)}</div>
                <div className="stat-sub">{fmtUsd(payoff.curve.summary.worstCaseHedgedUsd)} at the tail</div>
              </div>
              <div className="stat">
                <div className="stat-label">Break-even shock</div>
                <div className="stat-value">
                  {payoff.curve.summary.breakevenShockPct === null ? "—" : fmtPct(payoff.curve.summary.breakevenShockPct)}
                </div>
                <div className="stat-sub">cost-adjusted, downside</div>
              </div>
            </div>
          ) : null}

          <div className="card card-pad mt-16">
            <div className="between wrap">
              <div>
                <h3 className="card-title">{KIND_LABEL[selected.kind]} order preview</h3>
                <p className="card-sub">
                  {fmtUsd(selected.notionalUsd)} notional · {selected.leverage.toFixed(1)}x ·{" "}
                  {fmtUsd(selected.marginUsd)} margin · {selected.slippageBps} bps slippage
                </p>
              </div>
              <div className="row wrap">
                <span className="tag">max {fmtUsd(rec.policy.maxNotionalUsd)} notional</span>
                <span className="tag">≤ {rec.policy.maxLeverage.toFixed(1)}x leverage</span>
                <span className="tag">≤ {rec.policy.maxSlippageBps} bps</span>
              </div>
            </div>
            <div className="banner banner-warn mt-16">
              Policy caps are re-checked server-side when the payload is built. If any cap fails, the copilot returns the
              blocked checklist instead of calldata.
            </div>
          </div>

          <div className="between mt-16">
            <button className="btn btn-ghost" onClick={() => goto(2)}>
              ← Adjust hedge
            </button>
            <button className="btn btn-primary" onClick={buildTransaction} disabled={building}>
              {building ? (
                <>
                  <span className="spinner" /> Running policy firewall
                </>
              ) : (
                "Build policy-checked payload →"
              )}
            </button>
          </div>
        </>
      ) : null}

      {step === 4 ? (
        <>
          <div className="section-head">
            <div>
              <span className="eyebrow">Step 4 · Sign</span>
              <h2 className="section-title" style={{ marginTop: 9 }}>
                {build?.ok ? "Order passed the firewall" : "Review the execution package"}
              </h2>
              <p className="section-sub">
                Unsigned calldata is generated locally on the server. Signing happens exclusively in your wallet.
              </p>
            </div>
            {build?.ok ? <span className="badge badge-mint">All blockers passed</span> : null}
          </div>

          {buildError ? <div className="banner banner-error mb-16">{buildError}</div> : null}
          {building || !build ? (
            <div className="card card-pad">
              <div className="skeleton" style={{ height: 26, width: "42%" }} />
              <div className="skeleton mt-16" style={{ height: 260 }} />
            </div>
          ) : (
            <div className="grid-2" style={{ alignItems: "start" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <div className="card card-pad">
                  <div className="card-head">
                    <div>
                      <h3 className="card-title">{build.strategy ? KIND_LABEL[build.strategy.kind] : "Hedge order"}</h3>
                      <p className="card-sub">
                        {build.strategy?.market} · {build.strategy?.venueLabel} ·{" "}
                        {build.strategy ? fmtUsd(build.strategy.notionalUsd) : ""} notional
                      </p>
                    </div>
                    <span className={`badge ${build.ok ? "badge-mint" : "badge-red"}`}>
                      {build.ok ? "Approved" : "Blocked"}
                    </span>
                  </div>
                  <div className="kv">
                    <div className="kv-row">
                      <span className="kv-key">Chain</span>
                      <span className="kv-val">
                        {build.session?.payload.chainName ?? `Arbitrum Sepolia`} · {build.session?.payload.chainId ?? 421614}
                      </span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-key">Router</span>
                      <span className="kv-val">{build.session?.payload.to ?? build.payload?.to}</span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-key">Selector</span>
                      <span className="kv-val">{build.session?.payload.data.slice(0, 10) ?? "—"}…</span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-key">Expiry</span>
                      <span className="kv-val">
                        {build.strategy ? fmtDate(build.strategy.expiry, true) : "—"}
                      </span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-key">Margin impact</span>
                      <span className="kv-val">
                        {fmtUsd(build.simulation?.expectedMarginImpactUsd ?? build.session?.payload.simulation.expectedMarginImpactUsd ?? 0)}
                      </span>
                    </div>
                  </div>
                  {build.simulation || build.session?.payload.simulation ? (
                    <div className="notes">
                      {(build.simulation ?? build.session!.payload.simulation).notes.map((note) => (
                        <div className="note" key={note}>
                          <span>{note}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>

                {build.verdict ? (
                  <div className="card card-pad">
                    <div className="card-head">
                      <div>
                        <h3 className="card-title">Policy firewall</h3>
                        <p className="card-sub">
                          Deterministic checks executed before any calldata is returned to the client.
                        </p>
                      </div>
                      <span className={`badge ${build.verdict.ok ? "badge-mint" : "badge-red"}`}>
                        {build.verdict.checks.filter((c) => c.passed).length}/{build.verdict.checks.length} passed
                      </span>
                    </div>
                    <PolicyChecks verdict={build.verdict} />
                    {!build.verdict.ok ? (
                      <div className="banner banner-error mt-12">
                        The copilot will not sign this order. Adjust the hedge or update policy limits in the{" "}
                        <Link className="link-mint" href="/policy">
                          policy console
                        </Link>
                        .
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {build.session ? (
                  <div className="card card-pad">
                    <div className="card-head">
                      <div>
                        <h3 className="card-title">Unsigned calldata</h3>
                        <p className="card-sub">ABI-encoded openHedge(order) · simulation only</p>
                      </div>
                      <span className="badge">uint256 · 6dp</span>
                    </div>
                    <div className="codeblock">{build.session.payload.data}</div>
                  </div>
                ) : null}
              </div>

              <div className="card card-pad">
                <div className="card-head">
                  <div>
                    <h3 className="card-title">Sign in your wallet</h3>
                    <p className="card-sub">
                      {build.session
                        ? `Session ${shortAddress(build.session.id, 6)}`
                        : "No session was created because the firewall blocked the order."}
                    </p>
                  </div>
                  <span className="badge badge-amber">Non-custodial</span>
                </div>

                {build.ok && build.session ? (
                  <>
                    <SignPanel
                      session={build.session}
                      onRecorded={(execution) => setRecorded(execution)}
                    />
                    <div className="divider" />
                    <div className="between wrap">
                      <span className="field-hint">Share this review with a teammate:</span>
                      <Link className="btn btn-ghost btn-sm" href={`/copilot/${build.session.id}`}>
                        Open session page
                      </Link>
                    </div>
                    {recorded ? (
                      <div className="banner banner-mint mt-12">
                        Execution logged. <Link className="link-mint" href="/positions">View positions →</Link>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className="empty">
                    Fix the failing checks and rebuild the payload. Nothing was signed or stored.
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="between mt-16">
            <button className="btn btn-ghost" onClick={() => goto(3)}>
              ← Back to simulation
            </button>
            <Link className="btn btn-ghost" href="/policy">
              Review guardrails
            </Link>
          </div>
        </>
      ) : null}
    </div>
  );
}
