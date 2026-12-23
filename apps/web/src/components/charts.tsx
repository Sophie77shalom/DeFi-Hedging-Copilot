"use client";

import { useState } from "react";
import type { PayoffCurve, RiskLabel, RiskReport } from "@hedgecopilot/core";
import { fmtUsd } from "@/lib/format";

const COLORS: Record<RiskLabel, string> = {
  low: "#34d399",
  moderate: "#67e8f9",
  elevated: "#fbbf24",
  critical: "#fb7185",
};

export function RiskGauge({ score, label }: { score: number; label: RiskLabel }) {
  const pct = Math.min(Math.max(score, 0), 100);
  const r = 52;
  const cx = 78;
  const cy = 74;
  const arcLength = Math.PI * r;
  const color = COLORS[label];

  return (
    <svg viewBox="0 0 156 104" className="chart-svg" style={{ maxWidth: 210 }} role="img" aria-label={`Risk score ${score} of 100, ${label}`}>
      <path d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`} fill="none" stroke="#1b2630" strokeWidth="10" strokeLinecap="round" />
      <path
        d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
        fill="none"
        stroke={color}
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={`${(arcLength * pct) / 100} ${arcLength}`}
        style={{ filter: `drop-shadow(0 0 8px ${color}55)` }}
      />
      <text x={cx} y={cy - 12} textAnchor="middle" fill="#e9eef4" fontSize="30" fontWeight="600" fontFamily="var(--font-mono)">
        {Math.round(score)}
      </text>
      <text x={cx} y={cy + 6} textAnchor="middle" fill="#8794a1" fontSize="8.5" letterSpacing="1.5">
        RISK SCORE
      </text>
      <text x={cx} y={cy + 21} textAnchor="middle" fill={color} fontSize="8.5" letterSpacing="1.5">
        {label.toUpperCase()}
      </text>
      <text x={cx - r} y={cy + 14} textAnchor="middle" fill="#4d5964" fontSize="7.5">0</text>
      <text x={cx + r} y={cy + 14} textAnchor="middle" fill="#4d5964" fontSize="7.5">100</text>
    </svg>
  );
}

export function ScenarioStrip({ scenarios }: { scenarios: RiskReport["scenarios"] }) {
  const maxAbs = Math.max(...scenarios.map((s) => Math.abs(s.pnlUsd)), 1);
  const first = scenarios[0];
  const last = scenarios[scenarios.length - 1];
  return (
    <div style={{ width: "100%" }}>
      <div className="scenario-strip" aria-hidden>
        {scenarios.map((s) => {
          const h = Math.max((Math.abs(s.pnlUsd) / maxAbs) * 100, 3);
          return (
            <span
              key={s.shockPct}
              className={`scenario-bar ${s.pnlUsd >= 0 ? "up" : ""}`}
              style={{ height: `${h}%` }}
              title={`${s.shockPct > 0 ? "+" : ""}${s.shockPct}% shock → ${fmtUsd(s.pnlUsd)}`}
            />
          );
        })}
      </div>
      <div className="scenario-labels">
        <span>{first ? `${first.shockPct}%` : "—"}</span>
        <span>PnL / shock</span>
        <span>{last ? `+${last.shockPct}%` : "—"}</span>
      </div>
    </div>
  );
}

export function PayoffChart({ curve, height = 300 }: { curve: PayoffCurve; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const points = curve.points;
  if (points.length === 0) return <div className="empty">No simulation points.</div>;

  const W = 780;
  const H = height;
  const m = { l: 58, r: 16, t: 16, b: 32 };
  const xs = points.map((p) => p.shockPct);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const ys = points.flatMap((p) => [p.unhedgedUsd, p.hedgedUsd, 0]);
  let minY = Math.min(...ys);
  let maxY = Math.max(...ys);
  const span = maxY - minY || Math.max(Math.abs(maxY), 1000) * 0.4;
  minY -= span * 0.12;
  maxY += span * 0.12;

  const plotW = W - m.l - m.r;
  const plotH = H - m.t - m.b;
  const sx = (x: number) => m.l + ((x - minX) / (maxX - minX || 1)) * plotW;
  const sy = (y: number) => m.t + (1 - (y - minY) / (maxY - minY || 1)) * plotH;
  const zeroY = sy(0);
  const path = (key: "unhedgedUsd" | "hedgedUsd") =>
    points.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.shockPct).toFixed(1)},${sy(p[key]).toFixed(1)}`).join(" ");
  const area = `${path("hedgedUsd")} L${sx(points[points.length - 1]!.shockPct).toFixed(1)},${zeroY.toFixed(1)} L${sx(points[0]!.shockPct).toFixed(1)},${zeroY.toFixed(1)} Z`;

  const gridCount = 4;
  const gridValues = Array.from({ length: gridCount + 1 }, (_, i) => minY + ((maxY - minY) * i) / gridCount);
  const xTicks = Array.from(new Set([minX, Math.round(minX / 2), 0, Math.round(maxX / 2), maxX]));

  const active = hover !== null ? points[Math.min(Math.max(hover, 0), points.length - 1)] : null;

  function onMove(event: React.MouseEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const relX = ((event.clientX - rect.left) / rect.width) * W;
    const ratio = Math.min(Math.max((relX - m.l) / plotW, 0), 1);
    setHover(Math.round(ratio * (points.length - 1)));
  }

  const tooltipX = active ? Math.min(Math.max(sx(active.shockPct) + 14, m.l), W - 212) : 0;
  const tooltipY = active ? Math.min(Math.max(sy(active.hedgedUsd) - 40, 8), H - 108) : 0;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="chart-svg"
      role="img"
      aria-label="Portfolio payoff across price shocks, hedged versus unhedged"
      onMouseMove={onMove}
      onMouseLeave={() => setHover(null)}
    >
      <defs>
        <linearGradient id="payoffArea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#34d399" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#34d399" stopOpacity="0" />
        </linearGradient>
      </defs>
      {gridValues.map((v) => (
        <g key={v}>
          <line x1={m.l} x2={W - m.r} y1={sy(v)} y2={sy(v)} stroke="rgba(148,163,184,0.09)" strokeWidth="1" />
          <text x={m.l - 9} y={sy(v) + 3.5} textAnchor="end" fill="#5c6a76" fontSize="9.5" fontFamily="var(--font-mono)">
            {fmtUsd(v, { compact: true })}
          </text>
        </g>
      ))}
      <line x1={m.l} x2={W - m.r} y1={zeroY} y2={zeroY} stroke="rgba(148,163,184,0.32)" strokeWidth="1" strokeDasharray="4 4" />
      {xTicks.map((t) => (
        <text key={t} x={sx(t)} y={H - 10} textAnchor="middle" fill="#5c6a76" fontSize="9.5" fontFamily="var(--font-mono)">
          {t > 0 ? `+${t}` : t}%
        </text>
      ))}

      {curve.hedged ? <path d={area} fill="url(#payoffArea)" /> : null}
      <path d={path("unhedgedUsd")} fill="none" stroke="#64748b" strokeWidth="1.8" strokeDasharray="5 4" />
      <path d={path("hedgedUsd")} fill="none" stroke="#6ee7b7" strokeWidth="2.4" strokeLinejoin="round" />

      {active ? (
        <g pointerEvents="none">
          <line x1={sx(active.shockPct)} x2={sx(active.shockPct)} y1={m.t} y2={H - m.b} stroke="rgba(148,163,184,0.3)" strokeDasharray="3 4" />
          <circle cx={sx(active.shockPct)} cy={sy(active.hedgedUsd)} r="4" fill="#6ee7b7" stroke="#04120c" strokeWidth="1.5" />
          <circle cx={sx(active.shockPct)} cy={sy(active.unhedgedUsd)} r="3" fill="#94a3b3" />
          <rect x={tooltipX} y={tooltipY} width="198" height="94" rx="9" fill="#0b1117" stroke="rgba(148,163,184,0.25)" />
          <text x={tooltipX + 12} y={tooltipY + 18} fill="#e9eef4" fontSize="10.5" fontFamily="var(--font-mono)">
            Shock {active.shockPct > 0 ? "+" : ""}
            {active.shockPct}%
          </text>
          <circle cx={tooltipX + 15} cy={tooltipY + 34} r="3" fill="#6ee7b7" />
          <text x={tooltipX + 24} y={tooltipY + 38} fill="#9fb0bd" fontSize="9.5">
            Hedged
          </text>
          <text x={tooltipX + 185} y={tooltipY + 38} textAnchor="end" fill="#e9eef4" fontSize="9.5" fontFamily="var(--font-mono)">
            {fmtUsd(active.hedgedUsd)}
          </text>
          <circle cx={tooltipX + 15} cy={tooltipY + 52} r="3" fill="#64748b" />
          <text x={tooltipX + 24} y={tooltipY + 56} fill="#9fb0bd" fontSize="9.5">
            Unhedged
          </text>
          <text x={tooltipX + 185} y={tooltipY + 56} textAnchor="end" fill="#e9eef4" fontSize="9.5" fontFamily="var(--font-mono)">
            {fmtUsd(active.unhedgedUsd)}
          </text>
          <text x={tooltipX + 12} y={tooltipY + 74} fill="#5c6a76" fontSize="8.5" fontFamily="var(--font-mono)">
            ETH {fmtUsd(active.ethPriceUsd)} · BTC {fmtUsd(active.btcPriceUsd)}
          </text>
          <text x={tooltipX + 12} y={tooltipY + 86} fill="#5c6a76" fontSize="8.5" fontFamily="var(--font-mono)">
            LP vs HODL {active.ilPct.toFixed(2)}%
          </text>
        </g>
      ) : null}
    </svg>
  );
}

export function IlChart({ curve, height = 140 }: { curve: PayoffCurve; height?: number }) {
  const points = curve.points;
  if (points.length === 0) return null;
  const W = 420;
  const H = height;
  const m = { l: 6, r: 6, t: 8, b: 18 };
  const minX = Math.min(...points.map((p) => p.shockPct));
  const maxX = Math.max(...points.map((p) => p.shockPct));
  const values = points.map((p) => p.ilPct);
  const minY = Math.min(...values, 0);
  const maxY = Math.max(...values, 0);
  const span = maxY - minY || 1;
  const sx = (x: number) => m.l + ((x - minX) / (maxX - minX || 1)) * (W - m.l - m.r);
  const sy = (y: number) => m.t + (1 - (y - (minY - span * 0.15)) / (maxY - minY || 1) / 1.3) * (H - m.t - m.b);
  const d = points.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.shockPct).toFixed(1)},${sy(p.ilPct).toFixed(1)}`).join(" ");
  const zeroY = sy(0);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg" role="img" aria-label="Impermanent loss versus HODL across price shocks">
      <defs>
        <linearGradient id="ilArea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fb7185" stopOpacity="0" />
          <stop offset="100%" stopColor="#fb7185" stopOpacity="0.18" />
        </linearGradient>
      </defs>
      <line x1={m.l} x2={W - m.r} y1={zeroY} y2={zeroY} stroke="rgba(148,163,184,0.25)" strokeDasharray="3 3" />
      <path d={`${d} L${sx(points[points.length - 1]!.shockPct)},${zeroY} L${sx(points[0]!.shockPct)},${zeroY} Z`} fill="url(#ilArea)" />
      <path d={d} fill="none" stroke="#fb7185" strokeWidth="1.8" />
      <text x={m.l} y={H - 4} fill="#5c6a76" fontSize="8" fontFamily="var(--font-mono)">
        {minX}%
      </text>
      <text x={W - m.r} y={H - 4} textAnchor="end" fill="#5c6a76" fontSize="8" fontFamily="var(--font-mono)">
        +{maxX}%
      </text>
      <text x={W / 2} y={H - 4} textAnchor="middle" fill="#5c6a76" fontSize="8" fontFamily="var(--font-mono)">
        IL vs HODL
      </text>
    </svg>
  );
}
