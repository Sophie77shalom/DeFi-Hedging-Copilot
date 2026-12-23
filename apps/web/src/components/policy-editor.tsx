"use client";

import { useMemo, useState } from "react";
import type { Policy, PolicyVerdict, Venue } from "@hedgecopilot/core";
import { VENUE_LABELS } from "@hedgecopilot/core";
import { fmtUsd, clampNumber } from "@/lib/format";
import { PolicyChecks } from "./policy-checks";

interface PresetOption {
  id: string;
  label: string;
  address: string;
}

interface DryRunResult {
  ok: boolean;
  verdict: PolicyVerdict;
  notionalUsd?: number;
  summary?: string;
}

const STRATEGY_OPTIONS = [
  { id: "hyperliquid-testnet-perp-short", label: "Hyperliquid · perp short", venue: "hyperliquid-testnet" as Venue },
  { id: "gmx-v2-testnet-perp-short", label: "GMX v2 · perp short", venue: "gmx-v2-testnet" as Venue },
  { id: "derive-testnet-put-collar", label: "Derive · put collar", venue: "derive-testnet" as Venue },
  { id: "derive-testnet-protective-put", label: "Derive · protective put", venue: "derive-testnet" as Venue },
];

const VENUES: Venue[] = ["hyperliquid-testnet", "gmx-v2-testnet", "derive-testnet"];

export function PolicyEditor({
  initial,
  defaults,
  presets,
  storage,
}: {
  initial: Policy;
  defaults: Policy;
  presets: PresetOption[];
  storage: "upstash" | "memory";
}) {
  const [draft, setDraft] = useState<Policy>(initial);
  const [saved, setSaved] = useState<Policy>(initial);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [presetId, setPresetId] = useState(presets[0]?.id ?? "whale-eth-lp");
  const [strategyId, setStrategyId] = useState(STRATEGY_OPTIONS[0]!.id);
  const [hedgeRatio, setHedgeRatio] = useState(1);
  const [horizonDays, setHorizonDays] = useState(30);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<DryRunResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(saved), [draft, saved]);
  const preset = presets.find((p) => p.id === presetId) ?? presets[0];

  function patch<K extends keyof Policy>(key: K, value: Policy[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setSaveMessage(null);
    setSaveError(null);
  }

  function toggleVenue(venue: Venue) {
    const active = draft.allowedVenues.includes(venue);
    if (active && draft.allowedVenues.length === 1) {
      setSaveError("At least one execution venue must stay approved.");
      return;
    }
    patch(
      "allowedVenues",
      active ? draft.allowedVenues.filter((v) => v !== venue) : [...draft.allowedVenues, venue],
    );
  }

  async function save() {
    if (draft.minExpiryDays > draft.maxExpiryDays) {
      setSaveError("Minimum expiry cannot exceed maximum expiry.");
      return;
    }
    setSaving(true);
    setSaveError(null);
    setSaveMessage(null);
    try {
      const res = await fetch("/api/policy", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft),
      });
      const data = (await res.json()) as { error?: string; policy?: Policy };
      if (!res.ok || !data.policy) throw new Error(data.error ?? "Could not save policy");
      setSaved(data.policy);
      setDraft(data.policy);
      setSaveMessage(`Guardrails persisted to ${storage === "upstash" ? "Upstash Redis" : "in-memory store"}.`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not save policy");
    } finally {
      setSaving(false);
    }
  }

  async function dryRun() {
    if (!preset) return;
    setTesting(true);
    setTestError(null);
    setTestResult(null);
    try {
      const res = await fetch("/api/execution/build-tx", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          address: preset.address,
          presetId: preset.id,
          strategyId,
          hedgeRatio,
          horizonDays,
          dryRun: true,
          draftPolicy: draft,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        verdict?: PolicyVerdict;
        strategy?: { notionalUsd: number; marginUsd: number; venueLabel: string };
        availableStrategies?: string[];
        preview?: { simulation?: { expectedPriceImpactBps?: number; notes?: string[] } };
      };
      if (data.verdict) {
        setTestResult({
          ok: Boolean(data.verdict.ok),
          verdict: data.verdict,
          notionalUsd: data.strategy?.notionalUsd,
          summary: data.strategy
            ? `${data.strategy.venueLabel} · ${fmtUsd(data.strategy.notionalUsd ?? 0)} notional · ${fmtUsd(data.strategy.marginUsd ?? 0)} margin`
            : undefined,
        });
      }
      if (!res.ok) {
        throw new Error(
          data.availableStrategies?.length
            ? `${data.error ?? "Strategy unavailable"} Available: ${data.availableStrategies.join(", ")}.`
            : data.error ?? "Dry run rejected the draft policy",
        );
      }
    } catch (err) {
      setTestError(err instanceof Error ? err.message : "Dry run rejected the draft policy");
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="policy-layout">
      <div className="card card-pad">
        <div className="card-head">
          <div>
            <h3 className="card-title">Guardrail configuration</h3>
            <p className="card-sub">
              Enforcement is deterministic and runs server-side on every build-tx call. The AI never widens a cap.
            </p>
          </div>
          <span className={`badge ${storage === "upstash" ? "badge-mint" : "badge-cyan"}`}>
            {storage === "upstash" ? "Upstash" : "In-memory"}
          </span>
        </div>

        <div className="control">
          <div className="control-head">
            <div>
              <div className="control-name">Max leverage</div>
              <div className="control-desc">Caps effective leverage on any perp leg.</div>
            </div>
            <span className="control-value">{draft.maxLeverage.toFixed(1)}x</span>
          </div>
          <div className="range-row">
            <input
              className="range"
              type="range"
              min={1}
              max={5}
              step={0.1}
              value={draft.maxLeverage}
              onChange={(e) => patch("maxLeverage", Number(e.target.value))}
              aria-label="Max leverage"
            />
          </div>
        </div>

        <div className="control">
          <div className="control-head">
            <div>
              <div className="control-name">Max delta hedge ratio</div>
              <div className="control-desc">Share of directional delta the hedge may cover. Never above 100%.</div>
            </div>
            <span className="control-value">{(draft.maxDeltaHedgeRatio * 100).toFixed(0)}%</span>
          </div>
          <div className="range-row">
            <input
              className="range"
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={draft.maxDeltaHedgeRatio}
              onChange={(e) => patch("maxDeltaHedgeRatio", Number(e.target.value))}
              aria-label="Max delta hedge ratio"
            />
          </div>
        </div>

        <div className="control">
          <div className="control-head">
            <div>
              <div className="control-name">Max slippage</div>
              <div className="control-desc">Hard ceiling on execution slippage in basis points.</div>
            </div>
            <span className="control-value">{draft.maxSlippageBps} bps</span>
          </div>
          <div className="range-row">
            <input
              className="range"
              type="range"
              min={1}
              max={200}
              step={1}
              value={draft.maxSlippageBps}
              onChange={(e) => patch("maxSlippageBps", Math.round(Number(e.target.value)))}
              aria-label="Max slippage in basis points"
            />
          </div>
        </div>

        <div className="control">
          <div className="control-head">
            <div>
              <div className="control-name">Max hedge notional</div>
              <div className="control-desc">Largest USD notional a single order may stage.</div>
            </div>
            <span className="control-value">{fmtUsd(draft.maxNotionalUsd, { compact: true })}</span>
          </div>
          <input
            className="number-input"
            type="number"
            min={1000}
            max={100_000_000}
            step={1000}
            value={draft.maxNotionalUsd}
            onChange={(e) => patch("maxNotionalUsd", clampNumber(Number(e.target.value), 1_000, 100_000_000))}
            aria-label="Max hedge notional in USD"
          />
        </div>

        <div className="control">
          <div className="control-head">
            <div>
              <div className="control-name">Expiry window</div>
              <div className="control-desc">Every hedge must expire inside this window (days).</div>
            </div>
            <span className="control-value">
              {draft.minExpiryDays}–{draft.maxExpiryDays}d
            </span>
          </div>
          <div className="grid-2">
            <label className="field">
              <span className="field-label">Minimum days</span>
              <input
                className="number-input"
                type="number"
                min={1}
                max={60}
                value={draft.minExpiryDays}
                onChange={(e) => patch("minExpiryDays", Math.round(clampNumber(Number(e.target.value), 1, 60)))}
              />
            </label>
            <label className="field">
              <span className="field-label">Maximum days</span>
              <input
                className="number-input"
                type="number"
                min={1}
                max={365}
                value={draft.maxExpiryDays}
                onChange={(e) => patch("maxExpiryDays", Math.round(clampNumber(Number(e.target.value), 1, 365)))}
              />
            </label>
          </div>
        </div>

        <div className="control">
          <div className="control-head">
            <div>
              <div className="control-name">Allowed venues</div>
              <div className="control-desc">Orders routed anywhere else are rejected before signing.</div>
            </div>
          </div>
          <div className="venue-grid">
            {VENUES.map((venue) => {
              const active = draft.allowedVenues.includes(venue);
              return (
                <button
                  key={venue}
                  type="button"
                  className={`venue-option ${active ? "active" : ""}`}
                  onClick={() => toggleVenue(venue)}
                  aria-pressed={active}
                >
                  <div className="vname">{VENUE_LABELS[venue]}</div>
                  <div className="vdetail">{active ? "Approved" : "Blocked"}</div>
                </button>
              );
            })}
          </div>
        </div>

        <label className="toggle-row" style={{ cursor: "pointer" }}>
          <div>
            <div className="control-name">Require stop-loss</div>
            <div className="control-desc">Rejects any order missing a protective stop price.</div>
          </div>
          <input
            type="checkbox"
            className="toggle"
            checked={draft.requireStopLoss}
            onChange={(e) => patch("requireStopLoss", e.target.checked)}
          />
        </label>

        <div className="control">
          <div className="control-head">
            <div>
              <div className="control-name">Max open positions</div>
              <div className="control-desc">Counts signed, non-demo hedges for the scanned owner.</div>
            </div>
            <span className="control-value">{draft.maxOpenPositions}</span>
          </div>
          <div className="range-row">
            <input
              className="range"
              type="range"
              min={1}
              max={10}
              step={1}
              value={draft.maxOpenPositions}
              onChange={(e) => patch("maxOpenPositions", Math.round(Number(e.target.value)))}
              aria-label="Max open positions"
            />
          </div>
        </div>

        {draft.allowedTargets.length > 0 ? (
          <div className="banner banner-info">
            Router allowlist active: {draft.allowedTargets.length} pinned target address
            {draft.allowedTargets.length === 1 ? "" : "es"}.
          </div>
        ) : null}

        {saveError ? <div className="banner banner-error">{saveError}</div> : null}
        {saveMessage ? <div className="banner banner-mint">{saveMessage}</div> : null}

        <div className="row wrap mt-16" style={{ justifyContent: "space-between" }}>
          <button
            className="btn btn-ghost"
            onClick={() => {
              setDraft(defaults);
              setSaveMessage(null);
              setSaveError(null);
            }}
            disabled={saving}
          >
            Reset to defaults
          </button>
          <div className="row" style={{ alignItems: "center" }}>
            {dirty ? <span className="tiny dim">Unsaved changes</span> : null}
            <button className="btn btn-primary" onClick={save} disabled={saving || !dirty}>
              {saving ? (
                <>
                  <span className="spinner" /> Saving
                </>
              ) : (
                "Save guardrails"
              )}
            </button>
          </div>
        </div>
      </div>

      <div className="sticky-side" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="card card-pad">
          <div className="card-head">
            <div>
              <h3 className="card-title">Firewall dry run</h3>
              <p className="card-sub">
                Tests the unsaved draft against a real deterministic scan. Nothing is persisted or signed.
              </p>
            </div>
            <span className="badge badge-amber">dry run</span>
          </div>

          <label className="field">
            <span className="field-label">Portfolio</span>
            <select className="input select" value={presetId} onChange={(e) => setPresetId(e.target.value)}>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span className="field-label">Strategy</span>
            <select className="input select" value={strategyId} onChange={(e) => setStrategyId(e.target.value)}>
              {STRATEGY_OPTIONS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span className="field-label">Hedge ratio · {(hedgeRatio * 100).toFixed(0)}%</span>
            <input
              className="range"
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={hedgeRatio}
              onChange={(e) => setHedgeRatio(Number(e.target.value))}
            />
          </label>

          <label className="field">
            <span className="field-label">Horizon · {horizonDays}d</span>
            <input
              className="range"
              type="range"
              min={7}
              max={90}
              step={1}
              value={horizonDays}
              onChange={(e) => setHorizonDays(Number(e.target.value))}
            />
          </label>

          <button className="btn btn-primary btn-block" onClick={dryRun} disabled={testing || !preset}>
            {testing ? (
              <>
                <span className="spinner" /> Evaluating
              </>
            ) : (
              "Evaluate draft policy"
            )}
          </button>

          {testError ? <div className="banner banner-error mt-12">{testError}</div> : null}

          {testResult ? (
            <div className="mt-16">
              <div className="row between" style={{ marginBottom: 10 }}>
                <span className={`badge ${testResult.ok ? "badge-mint" : "badge-red"}`}>
                  {testResult.ok ? "Approved" : "Blocked"}
                </span>
                <span className="tiny dim">
                  {testResult.verdict.checks.filter((c) => c.passed).length}/{testResult.verdict.checks.length} checks
                </span>
              </div>
              {testResult.summary ? <div className="card-sub mb-8">{testResult.summary}</div> : null}
              <PolicyChecks verdict={testResult.verdict} />
            </div>
          ) : null}
        </div>

        <div className="card card-pad">
          <h3 className="card-title">How enforcement works</h3>
          <div className="notes mt-12">
            <div className="note">1. Policy is loaded server-side on every build-tx request.</div>
            <div className="note">2. Strategies are recomputed from the indexed portfolio, never trusted from the client.</div>
            <div className="note">3. Any failed check returns HTTP 422 with the full verdict and no signable payload.</div>
            <div className="note">4. The AI explainer only narrates passing strategies; it cannot alter guardrails.</div>
          </div>
        </div>
      </div>
    </div>
  );
}
