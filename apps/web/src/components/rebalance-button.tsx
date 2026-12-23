"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface CronResponse {
  checked?: number;
  queued?: number;
  thresholdPct?: number;
  error?: string;
}

export function RebalanceButton({ thresholdPct }: { thresholdPct: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/jobs/rebalance-check", { method: "POST" });
      const data = (await res.json()) as CronResponse;
      if (!res.ok) throw new Error(data.error ?? "Rebalance sweep failed");
      const queued = data.queued ?? 0;
      setMessage(
        queued > 0
          ? `Checked ${data.checked ?? 0} hedges · queued ${queued} rebalance${queued === 1 ? "" : "s"} over the ${thresholdPct}% drift trigger.`
          : `Checked ${data.checked ?? 0} hedges · all within the ${thresholdPct}% drift band.`,
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rebalance sweep failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ textAlign: "right" }}>
      <button className="btn btn-primary btn-sm" onClick={run} disabled={busy}>
        {busy ? (
          <>
            <span className="spinner" /> Sweeping
          </>
        ) : (
          "Run rebalance check"
        )}
      </button>
      {message ? (
        <div className="field-hint" style={{ marginTop: 8, maxWidth: 360 }}>
          {message}
        </div>
      ) : null}
      {error ? (
        <div className="form-error" style={{ marginTop: 8 }}>
          {error}
        </div>
      ) : null}
    </div>
  );
}
