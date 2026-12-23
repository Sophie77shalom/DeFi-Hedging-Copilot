export type Hex = `0x${string}`;
export type Address = `0x${string}`;

export type VolatileSymbol = "ETH" | "BTC" | "SOL" | "ARB" | "OP" | "AVAX";
export type AssetSymbol = VolatileSymbol | "USDC" | "USDT" | "DAI" | "wstETH";

export type Venue = "hyperliquid-testnet" | "gmx-v2-testnet" | "derive-testnet";

export type StrategyKind = "perp-short" | "protective-put" | "put-collar";

export type RiskLabel = "low" | "moderate" | "elevated" | "critical";

export type PortfolioSource = "mock" | "rpc" | "wallet";

export interface PriceMap {
  ETH: number;
  BTC: number;
  SOL: number;
  ARB: number;
  OP: number;
  AVAX: number;
  USDC: number;
  USDT: number;
  DAI: number;
  wstETH: number;
}

export interface SpotHolding {
  symbol: AssetSymbol;
  amount: number;
  priceUsd: number;
  /** Venue or wallet label used for display only. */
  location: string;
}

export interface LpPosition {
  id: string;
  protocol: "uniswap-v3" | "uniswap-v4" | "aerodrome";
  pair: [AssetSymbol, AssetSymbol];
  feeTierBps: number;
  /** Tick bounds of the concentrated range, token1 per token0. */
  tickLower: number;
  tickUpper: number;
  currentTick: number;
  /** Uniswap-v3 style liquidity L, in raw units of the pair. */
  liquidity: number;
  /** When set, liquidity is derived from desired token amounts at scan time. */
  initialAmount0?: number;
  initialAmount1?: number;
  price0Usd: number;
  price1Usd: number;
}

export interface LendingPosition {
  id: string;
  protocol: "aave-v3" | "compound-v3";
  collateralSymbol: AssetSymbol;
  collateralAmount: number;
  collateralPriceUsd: number;
  debtSymbol: "USDC" | "USDT" | "DAI";
  debtAmount: number;
  liquidationThresholdBps: number;
  /** Annual borrow rate, percent. */
  borrowAprPct: number;
}

export interface Portfolio {
  address: Address;
  label: string;
  scannedAt: string;
  source: PortfolioSource;
  chainId: number;
  chainName: string;
  holdings: SpotHolding[];
  lps: LpPosition[];
  lending: LendingPosition[];
  prices: PriceMap;
  /** Set when an on-chain read failed and the deterministic indexer was used. */
  degradedReason?: string;
}

export interface PositionBreakdown {
  id: string;
  label: string;
  kind: "spot" | "lp" | "lending";
  valueUsd: number;
  deltaUsd: number;
  detail: string;
}

export interface AssetExposure {
  symbol: AssetSymbol;
  spotUsd: number;
  lpUsd: number;
  debtUsd: number;
  netDeltaUsd: number;
}

export interface ShockScenario {
  shockPct: number;
  portfolioValueUsd: number;
  pnlUsd: number;
  pnlPct: number;
}

export interface RiskReport {
  totalEquityUsd: number;
  totalAssetsUsd: number;
  totalDebtUsd: number;
  netDeltaUsd: number;
  grossExposureUsd: number;
  directionalRatio: number;
  deltaByAsset: AssetExposure[];
  positions: PositionBreakdown[];
  /** Worst LP mark-to-market loss vs. HODL across the +/-30% grid. */
  il30Pct: number;
  /** LP value change at a -30% shock, percent of current LP value. */
  lpDown30Pct: number;
  healthFactor: number | null;
  liquidationBufferPct: number | null;
  riskScore: number;
  riskLabel: RiskLabel;
  concentrationPct: number;
  hedgeRatioRecommended: number;
  scenarios: ShockScenario[];
  notes: string[];
  generatedAt: string;
}

export interface HedgeLeg {
  action: "buy" | "sell";
  instrument: "perp" | "put" | "call";
  market: string;
  sizeUsd: number;
  strikeUsd?: number;
  premiumUsd?: number;
}

export interface HedgeStrategy {
  id: string;
  kind: StrategyKind;
  venue: Venue;
  venueLabel: string;
  market: string;
  side: "short" | "long-protection";
  notionalUsd: number;
  leverage: number;
  marginUsd: number;
  slippageBps: number;
  entryPriceUsd: number;
  stopLossUsd: number;
  expiry: string;
  horizonDays: number;
  strikeUsd?: number;
  callStrikeUsd?: number;
  premiumUsd: number;
  costUsd: number;
  costBps: number;
  maxLossUsd: number;
  riskReductionPct: number;
  estFundingAprPct: number;
  score: number;
  complexity: "low" | "medium" | "high";
  legs: HedgeLeg[];
  rationale: string;
}

export interface Policy {
  maxLeverage: number;
  maxDeltaHedgeRatio: number;
  maxSlippageBps: number;
  maxNotionalUsd: number;
  minExpiryDays: number;
  maxExpiryDays: number;
  allowedVenues: Venue[];
  requireStopLoss: boolean;
  maxOpenPositions: number;
  /** Additional hard block on unlisted target addresses. */
  allowedTargets: Address[];
}

export interface PolicyCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
  severity: "blocker" | "warning";
}

export interface PolicyVerdict {
  ok: boolean;
  checks: PolicyCheck[];
  violations: string[];
  evaluatedAt: string;
}

export interface HedgeOrder {
  sessionId: Hex;
  market: Hex;
  side: 1 | 2;
  notionalUsd: number;
  sizeX18: string;
  leverageBps: number;
  slippageBps: number;
  stopLossX18: string;
  expiry: number;
  nonce: string;
}

export interface TypedDataField {
  name: string;
  type: string;
}

export interface Eip712TypedData {
  domain: {
    name: string;
    version: string;
    chainId: number;
    verifyingContract: Address;
  };
  types: Record<string, TypedDataField[]>;
  primaryType: "HedgeOrder";
  message: {
    sessionId: Hex;
    market: string;
    side: number;
    notionalUsd: string;
    sizeX18: string;
    leverageBps: string;
    slippageBps: string;
    stopLossX18: string;
    expiry: string;
    nonce: string;
  };
}

export interface SimulationResult {
  success: boolean;
  expectedMarginImpactUsd: number;
  liquidationBufferAfterPct: number;
  estimatedGasUsd: number;
  reverts: string[];
  notes: string[];
}

export interface HedgeTransactionPayload {
  sessionId: Hex;
  chainId: number;
  chainName: string;
  to: Address;
  data: Hex;
  value: Hex;
  order: HedgeOrder;
  typedData: Eip712TypedData;
  simulation: SimulationResult;
  expectedTxHash: Hex;
}

export interface PayoffPoint {
  shockPct: number;
  ethPriceUsd: number;
  btcPriceUsd: number;
  unhedgedUsd: number;
  hedgedUsd: number;
  hedgePnlUsd: number;
  ilPct: number;
}

export interface PayoffSummary {
  maxDrawdownUnhedgedPct: number;
  maxDrawdownHedgedPct: number;
  hedgeCostUsd: number;
  breakevenShockPct: number | null;
  protectionRatio: number;
  worstCaseHedgedUsd: number;
  worstCaseUnhedgedUsd: number;
}

export interface PayoffCurve {
  points: PayoffPoint[];
  summary: PayoffSummary;
  baseEquityUsd: number;
  hedged: boolean;
}

export interface ScanOptions {
  presetId?: string;
  mode?: "auto" | "mock";
  rpcUrl?: string;
  prices?: Partial<PriceMap>;
}

export interface IndexerResult {
  portfolio: Portfolio;
  warnings: string[];
}
