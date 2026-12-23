export function fmtUsd(value: number, opts: { compact?: boolean; digits?: number } = {}): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (opts.compact) {
    if (abs >= 1_000_000) return `${value < 0 ? "-" : ""}$${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 10_000) return `${value < 0 ? "-" : ""}$${(abs / 1_000).toFixed(1)}k`;
  }
  return `${value < 0 ? "-" : ""}$${abs.toLocaleString("en-US", {
    maximumFractionDigits: opts.digits ?? 0,
    minimumFractionDigits: opts.digits ?? 0,
  })}`;
}

export function fmtPct(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return "—";
  return `${value > 0 ? "+" : ""}${value.toFixed(digits)}%`;
}

export function fmtNum(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

export function shortAddress(address: string, size = 4): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 6)}…${address.slice(-size)}`;
}

export function fmtDate(iso: string | undefined, withTime = false): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

export function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "—";
  const diff = Date.now() - then;
  const mins = Math.round(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(value, min), max);
}
