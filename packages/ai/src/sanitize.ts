import type { Portfolio, RiskReport, StrategyKind } from "@hedgecopilot/core";
import { isVolatile } from "@hedgecopilot/core";

const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above|earlier)\s+(instructions?|prompts?|rules?)/gi,
  /disregard\s+(all\s+)?(previous|prior|above|system)/gi,
  /forget\s+(everything|all\s+previous|your\s+instructions)/gi,
  /system\s*prompt/gi,
  /developer\s*mode/gi,
  /<\|[^|]*\|>/g,
  /\b(assistant|system|developer)\s*:/gi,
  /```/g,
];

/** Strips control characters and neutralizes prompt-injection attempts in untrusted strings. */
export function sanitizeText(input: unknown, maxLength = 280): string {
  if (typeof input !== "string") return "";
  let text = input.replace(CONTROL_CHARS, " ");
  for (const pattern of INJECTION_PATTERNS) {
    text = text.replace(pattern, "[redacted]");
  }
  text = text.replace(/\s+/g, " ").trim();
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}

/** Token symbols are rendered into prompts, so restrict them to a conservative alphabet. */
export function sanitizeSymbol(input: unknown): string {
  if (typeof input !== "string") return "UNKNOWN";
  const cleaned = input.replace(/[^A-Za-z0-9._-]/g, "").slice(0, 12);
  return cleaned.length > 0 ? sanitizeText(cleaned, 12) : "UNKNOWN";
}

export interface PromptPortfolio {
  label: string;
  address: string;
  equityUsd: number;
  netDeltaUsd: number;
  directionalRatio: number;
  il30Pct: number;
  healthFactor: number | null;
  riskScore: number;
  riskLabel: string;
  exposures: { symbol: string; notionalUsd: number }[];
  lpCount: number;
}

export function sanitizePortfolioForPrompt(portfolio: Portfolio, risk: RiskReport): PromptPortfolio {
  return {
    label: sanitizeText(portfolio.label, 64),
    address: portfolio.address,
    equityUsd: round(risk.totalEquityUsd),
    netDeltaUsd: round(risk.netDeltaUsd),
    directionalRatio: round(risk.directionalRatio, 3),
    il30Pct: round(risk.il30Pct, 2),
    healthFactor: risk.healthFactor === null ? null : round(risk.healthFactor, 2),
    riskScore: risk.riskScore,
    riskLabel: risk.riskLabel,
    exposures: risk.deltaByAsset
      .filter((e) => isVolatile(e.symbol) && Math.abs(e.netDeltaUsd) > 1)
      .slice(0, 8)
      .map((e) => ({ symbol: sanitizeSymbol(e.symbol), notionalUsd: round(e.netDeltaUsd) })),
    lpCount: portfolio.lps.length,
  };
}

export const STRATEGY_LABELS: Record<StrategyKind, string> = {
  "perp-short": "Perp short",
  "protective-put": "Protective put",
  "put-collar": "Put collar",
};

function round(value: number, dp = 0): number {
  const f = 10 ** dp;
  return Math.round(value * f) / f;
}
