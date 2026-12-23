"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PRESET_WALLETS, type Portfolio, type RiskReport } from "@hedgecopilot/core";
import { fmtNum, fmtPct, fmtUsd } from "@/lib/format";
import { RiskDashboard } from "./risk-dashboard";
import { ScannerForm } from "./scanner-form";

interface ScanResponse {
  portfolio: Portfolio;
  risk: RiskReport;
  warnings: string[];
}

export function HomeExperience() {
  const initialized = useRef(false);
  const [data, setData] = useState<ScanResponse | null>(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastQuery, setLastQuery] = useState<string>(`preset=${PRESET_WALLETS[0]!.id}`);

  async function scan(address: string, presetId?: string) {
    setScanning(true);
    setError(null);
    const preset = presetId ? PRESET_WALLETS.find((p) => p.id === presetId) : undefined;
    setLastQuery(
      preset ? `address=${address}&preset=${preset.id}` : `address=${address}`,
    );
    try {
      const res = await fetch("/api/positions/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address, presetId, mode: "auto" }),
      });
      const json = (await res.json()) as ScanResponse & { error?: string; issues?: { message: string }[] };
      if (!res.ok) throw new Error(json.error ?? json.issues?.[0]?.message ?? "Scan failed");
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scan failed");
    } finally {
      setScanning(false);
    }
  }

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    void scan(PRESET_WALLETS[0]!.address, PRESET_WALLETS[0]!.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const risk = data?.risk;
  const top = risk?.deltaByAsset.filter((e) => Math.abs(e.netDeltaUsd) > 1).slice(0, 3) ?? [];
  const coverage = risk ? Math.min(risk.hedgeRatioRecommended * 100, 100) : 0;

  return (
    <>
      <section className="hero shell">
        <div className="hero-copy">
          <span className="kicker">
            <span className="dot dot-mint" /> DeFi Hackathon 2026 · Testnet simulation
          </span>
          <h1>
            Your LP is long.
            <br />
            <span className="accent">Stay hedged.</span>
          </h1>
          <p className="hero-lead">
            Scan live LP and lending positions, quantify non-linear impermanent loss, and sign a policy-bounded hedge
            without moving a single token out of your wallet. No vaults. No custodial automation. No blind signing.
          </p>
          <ScannerForm onScan={scan} loading={scanning} />
          <div className="hero-proof">
            <span className="proof-chip">
              <span className="dot dot-mint" /> <strong>Zero custody</strong>
            </span>
            <span className="proof-chip">
              <span className="dot dot-mint" /> <strong>≤100%</strong> delta hedge cap
            </span>
            <span className="proof-chip">
              <span className="dot dot-mint" /> <strong>EIP-712</strong> wallet signing
            </span>
            <span className="proof-chip">
              <span className="dot dot-mint" /> Deterministic fallback
            </span>
          </div>
        </div>

        <div className="hero-visual">
          <div className="terminal-card">
            <div className="terminal-head">
              <span>Risk monitor</span>
              <span className="status">
                <span className="dot dot-mint" /> {scanning ? "Scanning" : "Live preset"}
              </span>
            </div>
            <div className="terminal-grid">
              <div className="terminal-cell">
                <div className="label">Net equity</div>
                {risk ? <div className="value">{fmtUsd(risk.totalEquityUsd, { compact: true })}</div> : <div className="skeleton mt-8" style={{ height: 22 }} />}
              </div>
              <div className="terminal-cell">
                <div className="label">Net delta</div>
                {risk ? <div className="value" style={{ color: "#fbbf24" }}>{fmtUsd(risk.netDeltaUsd, { compact: true })}</div> : <div className="skeleton mt-8" style={{ height: 22 }} />}
              </div>
              <div className="terminal-cell">
                <div className="label">IL at ±30%</div>
                {risk ? <div className="value" style={{ color: "#fb7185" }}>{fmtPct(risk.il30Pct)}</div> : <div className="skeleton mt-8" style={{ height: 22 }} />}
              </div>
              <div className="terminal-cell">
                <div className="label">Health factor</div>
                {risk ? (
                  <div className="value">{risk.healthFactor === null ? "—" : fmtNum(risk.healthFactor, 2)}</div>
                ) : (
                  <div className="skeleton mt-8" style={{ height: 22 }} />
                )}
              </div>
            </div>

            <div className="terminal-bar">
              <div className="between">
                <span>Recommended hedge coverage</span>
                <span className="mono">{risk ? `${coverage.toFixed(0)}%` : "—"}</span>
              </div>
              <div className="track">
                <div className="fill" style={{ width: `${coverage}%`, opacity: risk ? 1 : 0.2 }} />
              </div>
            </div>

            <div className="terminal-list">
              {top.length > 0
                ? top.map((e) => (
                    <div className="terminal-item" key={e.symbol}>
                      <span className="muted">{e.symbol} exposure</span>
                      <span className="mono">{fmtUsd(e.netDeltaUsd, { compact: true })}</span>
                    </div>
                  ))
                : [0, 1, 2].map((i) => <div className="skeleton" style={{ height: 30 }} key={i} />)}
              <div className="terminal-item">
                <span className="muted">Policy caps</span>
                <span className="mono">1.0x delta · 3x lev · 50 bps</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="shell section" id="report">
        {error ? <div className="banner banner-error mb-16">{error}</div> : null}
        {data ? (
          <RiskDashboard
            portfolio={data.portfolio}
            risk={data.risk}
            warnings={data.warnings}
            title="Scanner output"
            actions={
              <Link className="btn btn-primary btn-sm" href={`/copilot?${lastQuery}`}>
                Open in Copilot →
              </Link>
            }
          />
        ) : (
          <div className="card card-pad">
            <div className="skeleton" style={{ height: 26, width: "32%" }} />
            <div className="skeleton mt-16" style={{ height: 80 }} />
            <div className="skeleton mt-12" style={{ height: 260 }} />
          </div>
        )}
      </section>

      <section className="shell section home-lower">
        <div className="section-head">
          <div>
            <span className="eyebrow">The 60-second hedge</span>
            <h2 className="section-title" style={{ marginTop: 9 }}>
              Three layers, one wallet signature
            </h2>
          </div>
          <Link className="btn btn-ghost btn-sm" href="/simulator">
            Try the stress tester
          </Link>
        </div>
        <div className="grid-3">
          <div className="card how-card">
            <div className="how-num">01 / INDEX</div>
            <h3 className="how-title">Read positions without custody</h3>
            <p className="how-body">
              Public RPC balances plus deterministic LP tick fixtures. No LP NFTs are ever transferred, wrapped or
              deposited into a third-party vault.
            </p>
          </div>
          <div className="card how-card">
            <div className="how-num">02 / QUANTIFY</div>
            <h3 className="how-title">Price the non-linear risk</h3>
            <p className="how-body">
              Concentrated-liquidity delta, an impermanent-loss curve against HODL, liquidation distance and a 9-point
              shock grid drive every recommendation.
            </p>
          </div>
          <div className="card how-card">
            <div className="how-num">03 / EXECUTE</div>
            <h3 className="how-title">Sign inside the firewall</h3>
            <p className="how-body">
              The deterministic policy engine caps leverage, notional, slippage and expiry before returning unsigned
              EIP-712 calldata. Your wallet remains the only signer.
            </p>
          </div>
        </div>

        <div className="band mt-16">
          <div>
            <span className="eyebrow">Non-custodial by construction</span>
            <h3 style={{ marginTop: 10 }}>The server never touches your keys.</h3>
            <p>
              It reads public state, computes the hedge and returns a payload. Signing, approval and broadcast stay in
              your wallet. Testnet routers are simulation-gated; mainnet allowlists ship after the pilot.
            </p>
          </div>
          <div className="row wrap">
            <Link className="btn btn-primary" href="/copilot">
              Run the copilot
            </Link>
            <Link className="btn btn-ghost" href="/policy">
              Inspect guardrails
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
