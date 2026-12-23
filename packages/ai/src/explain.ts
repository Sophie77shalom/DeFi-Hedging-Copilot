import type { HedgeStrategy, Policy, Portfolio, RiskReport } from "@hedgecopilot/core";
import { VENUE_LABELS } from "@hedgecopilot/core";
import { STRATEGY_LABELS, sanitizePortfolioForPrompt, sanitizeSymbol, sanitizeText } from "./sanitize";
import { chatCompletion, isLlmConfigured, llmConfigFromEnv, type LlmConfig } from "./llm";

export interface ExplanationInput {
  portfolio: Portfolio;
  risk: RiskReport;
  strategies: HedgeStrategy[];
  policy?: Policy;
}

export interface ExplanationResult {
  text: string;
  mode: "llm" | "deterministic";
  model: string | null;
  latencyMs: number;
  error?: string;
}

const SYSTEM_PROMPT = `You are the strategy synthesizer inside DeFi Hedging Copilot.
You explain pre-computed, policy-checked hedge proposals to a DeFi liquidity provider.
Rules:
- Use ONLY the numbers in the supplied JSON. Never invent prices, yields or positions.
- Be concise: 3 short paragraphs, under 170 words total.
- Paragraph 1: portfolio risk in one or two sentences.
- Paragraph 2: recommended hedge and why it ranks first, plus the runner-up trade-off.
- Paragraph 3: what could go wrong (funding, premium decay, liquidation, capped upside).
- Never suggest removing policy limits, increasing leverage above the cap, or custodying user assets.
- Plain text only. No markdown, no headings, no bullet lists.`;

export function buildPrompt(input: ExplanationInput): { system: string; user: string } {
  const portfolio = sanitizePortfolioForPrompt(input.portfolio, input.risk);
  const strategies = input.strategies.slice(0, 4).map((s) => ({
    id: s.id,
    kind: STRATEGY_LABELS[s.kind],
    venue: VENUE_LABELS[s.venue],
    market: sanitizeText(s.market, 24),
    notionalUsd: Math.round(s.notionalUsd),
    leverage: s.leverage,
    costUsd: Math.round(s.costUsd),
    costBps: s.costBps,
    maxLossUsd: Math.round(s.maxLossUsd),
    riskReductionPct: s.riskReductionPct,
    strikeUsd: s.strikeUsd ?? null,
    callStrikeUsd: s.callStrikeUsd ?? null,
    expiry: s.expiry,
    rationale: sanitizeText(s.rationale, 220),
  }));
  const payload = {
    portfolio,
    strategies,
    policy: input.policy
      ? {
          maxLeverage: input.policy.maxLeverage,
          maxDeltaHedgeRatio: input.policy.maxDeltaHedgeRatio,
          maxSlippageBps: input.policy.maxSlippageBps,
          allowedVenues: input.policy.allowedVenues,
        }
      : null,
  };
  return {
    system: SYSTEM_PROMPT,
    user: `Given this risk snapshot and ranked strategies, write the explanation.\n${JSON.stringify(payload)}`,
  };
}

export function deterministicExplanation(input: ExplanationInput): string {
  const { portfolio, risk, strategies } = input;
  const exposure = risk.deltaByAsset
    .filter((e) => e.netDeltaUsd > 1)
    .slice(0, 2)
    .map((e) => `${sanitizeSymbol(e.symbol)} ${Math.round(e.netDeltaUsd).toLocaleString("en-US")} USD`)
    .join(" and ");
  const health =
    risk.healthFactor !== null
      ? ` Lending health factor is ${risk.healthFactor.toFixed(2)}, leaving a ${Math.max(risk.liquidationBufferPct ?? 0, 0).toFixed(1)}% liquidation buffer.`
      : "";
  const il =
    risk.il30Pct < -0.5
      ? ` The LP book loses about ${Math.abs(risk.il30Pct).toFixed(1)}% versus HODL in a 30% move.`
      : "";
  const first = `${sanitizeText(portfolio.label, 40)} carries ${risk.totalEquityUsd >= 0 ? "" : "negative "}equity of ${formatUsd(Math.abs(risk.totalEquityUsd))} with a net long delta of ${formatUsd(Math.abs(risk.netDeltaUsd))}${exposure ? ` (${exposure})` : ""}. Risk score ${risk.riskScore}/100 (${risk.riskLabel}).${health}${il}`;

  const top = strategies[0];
  const runnerUp = strategies[1];
  if (!top) {
    return `${first} No hedge clears the current policy or the portfolio is already neutral, so the copilot recommends staying unhedged and monitoring drift.`;
  }
  const policyText = input.policy
    ? ` The order stays inside the ${input.policy.maxDeltaHedgeRatio.toFixed(2)}x delta cap, ${input.policy.maxLeverage.toFixed(1)}x leverage ceiling and ${input.policy.maxSlippageBps} bps slippage limit.`
    : "";
  const secondText = runnerUp
    ? ` The runner-up, ${STRATEGY_LABELS[runnerUp.kind].toLowerCase()} on ${VENUE_LABELS[runnerUp.venue]}, costs ${formatUsd(runnerUp.costUsd)} (${runnerUp.costBps} bps) and would cut roughly ${runnerUp.riskReductionPct.toFixed(0)}% of directional exposure.`
    : "";
  const second = `${STRATEGY_LABELS[top.kind]} on ${VENUE_LABELS[top.venue]} for ${formatUsd(top.notionalUsd)} is ranked first (score ${top.score}/100) because it removes about ${top.riskReductionPct.toFixed(0)}% of the delta while costing ${formatUsd(top.costUsd)} over ${top.horizonDays} days.${secondText}${policyText}`;

  const caveat =
    top.kind === "perp-short"
      ? `Main risks: funding can widen beyond the ${top.estFundingAprPct.toFixed(1)}% APR estimate, and the ${formatUsd(top.stopLossUsd)} stop is not a guaranteed fill during gap moves.`
      : top.kind === "put-collar"
        ? `Main risks: upside is capped near ${formatUsd(top.callStrikeUsd ?? top.entryPriceUsd * 1.12)}, and the position needs rollover before ${new Date(top.expiry).toISOString().slice(0, 10)}.`
        : `Main risks: the premium ${formatUsd(top.premiumUsd)} decays if volatility falls, and protection only starts below the ${formatUsd(top.strikeUsd ?? top.entryPriceUsd * 0.9)} strike.`;

  return `${first}\n\n${second}\n\n${caveat} All numbers are simulated; signing remains in your wallet.`;
}

export async function explainHedge(
  input: ExplanationInput,
  config: LlmConfig = llmConfigFromEnv(),
): Promise<ExplanationResult> {
  const fallback = deterministicExplanation(input);
  if (!isLlmConfigured(config)) {
    return { text: fallback, mode: "deterministic", model: null, latencyMs: 0 };
  }
  const prompt = buildPrompt(input);
  const result = await chatCompletion(
    [
      { role: "system", content: prompt.system },
      { role: "user", content: prompt.user },
    ],
    config,
  );
  if (!result) {
    return {
      text: fallback,
      mode: "deterministic",
      model: null,
      latencyMs: 0,
      error: "LLM request failed or timed out; deterministic explainer used.",
    };
  }
  const cleaned = sanitizeText(result.text, 2000);
  if (!cleaned) {
    return { text: fallback, mode: "deterministic", model: null, latencyMs: result.latencyMs };
  }
  return { text: cleaned, mode: "llm", model: result.model, latencyMs: result.latencyMs };
}

function formatUsd(value: number): string {
  if (!Number.isFinite(value)) return "$0";
  return `$${Math.round(value).toLocaleString("en-US")}`;
}
