"use client";

import { useState } from "react";
import { PRESET_WALLETS } from "@hedgecopilot/core";
import { useAccount } from "wagmi";
import { shortAddress } from "@/lib/format";

export function ScannerForm({
  onScan,
  loading,
  initialPresetId,
  showWallet = true,
  ctaLabel = "Scan exposure",
}: {
  onScan: (address: string, presetId?: string) => void;
  loading: boolean;
  initialPresetId?: string;
  showWallet?: boolean;
  ctaLabel?: string;
}) {
  const initial = PRESET_WALLETS.find((p) => p.id === initialPresetId) ?? PRESET_WALLETS[0]!;
  const [address, setAddress] = useState<string>(initial.address);
  const [presetId, setPresetId] = useState<string | undefined>(initial.id);
  const [error, setError] = useState<string | null>(null);
  const { address: connected, isConnected } = useAccount();
  const selected = PRESET_WALLETS.find((p) => p.id === presetId);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const value = address.trim();
    if (!/^0x[0-9a-fA-F]{40}$/.test(value)) {
      setError("Enter a valid 0x-prefixed 20-byte EVM address.");
      return;
    }
    setError(null);
    onScan(value, presetId);
  }

  function selectPreset(id: string) {
    const preset = PRESET_WALLETS.find((p) => p.id === id);
    if (!preset) return;
    setPresetId(id);
    setAddress(preset.address);
    setError(null);
    onScan(preset.address, id);
  }

  return (
    <div className="scan-wrap">
      <form className="scan-form" onSubmit={submit}>
        <input
          className="scan-input"
          value={address}
          onChange={(e) => {
            setAddress(e.target.value);
            setPresetId(undefined);
          }}
          placeholder="0x… paste any public address"
          spellCheck={false}
          autoComplete="off"
          aria-label="Wallet address to scan"
        />
        <button className="btn btn-primary" type="submit" disabled={loading}>
          {loading ? (
            <>
              <span className="spinner" /> Scanning
            </>
          ) : (
            <>
              {ctaLabel}
              <span aria-hidden>→</span>
            </>
          )}
        </button>
      </form>
      {error ? <p className="form-error">{error}</p> : null}

      <div className="preset-row">
        {PRESET_WALLETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`preset-chip ${presetId === preset.id ? "active" : ""}`}
            onClick={() => selectPreset(preset.id)}
            disabled={loading}
          >
            <span className="dot dot-mint" />
            {preset.label}
          </button>
        ))}
        {showWallet && isConnected && connected ? (
          <button
            type="button"
            className="preset-chip"
            onClick={() => {
              setAddress(connected);
              setPresetId(undefined);
              setError(null);
              onScan(connected, undefined);
            }}
            disabled={loading}
          >
            <span className="dot dot-amber" />
            Connected {shortAddress(connected)}
          </button>
        ) : null}
      </div>

      {selected ? <p className="preset-hint">{selected.description} Press any preset to scan instantly.</p> : null}
      {!selected && address ? (
        <p className="preset-hint">
          Unknown wallets are indexed deterministically from the address hash, so judges always get a full simulation.
        </p>
      ) : null}
    </div>
  );
}
