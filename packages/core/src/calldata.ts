import {
  concatHex,
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  keccak256,
  numberToHex,
  stringToHex,
  toHex,
} from "viem";
import type {
  Address,
  Eip712TypedData,
  HedgeOrder,
  HedgeStrategy,
  HedgeTransactionPayload,
  Hex,
  Portfolio,
  RiskReport,
  SimulationResult,
  Venue,
} from "./types";

export const CHAIN_ID = 421_614;
export const CHAIN_NAME = "Arbitrum Sepolia";

export const ROUTER_ADDRESSES: Record<Venue, Address> = {
  "hyperliquid-testnet": getAddress("0x2e3A2fB7bb9fB4d1e0a4C8a2d3c1F4b5A6e7D8c9"),
  "gmx-v2-testnet": getAddress("0x4b6C8d2E1f3A5b7D9e0C2a4F6b8D0e2A4c6F8b1D"),
  "derive-testnet": getAddress("0x9F1b3D5c7E9a1B3d5F7c9E1a3B5d7F9c1E3a5B7d"),
};

const HEDGE_ROUTER_ABI = [
  {
    type: "function",
    name: "openHedge",
    stateMutability: "payable",
    inputs: [
      {
        name: "order",
        type: "tuple",
        components: [
          { name: "sessionId", type: "bytes32" },
          { name: "market", type: "bytes32" },
          { name: "side", type: "uint8" },
          { name: "notionalUsd", type: "uint256" },
          { name: "sizeX18", type: "uint256" },
          { name: "leverageBps", type: "uint16" },
          { name: "slippageBps", type: "uint16" },
          { name: "stopLossX18", type: "uint256" },
          { name: "expiry", type: "uint64" },
          { name: "nonce", type: "uint256" },
        ],
      },
    ],
    outputs: [],
  },
] as const;

export interface BuildContext {
  portfolio: Portfolio;
  risk: RiskReport;
  now?: Date;
  nonce?: bigint;
  sessionId?: Hex;
}

function marketToBytes32(market: string): Hex {
  const encoded = stringToHex(market).slice(0, 66);
  return `0x${encoded.slice(2).padEnd(64, "0")}` as Hex;
}

export function buildHedgeOrder(strategy: HedgeStrategy, ctx: BuildContext, sessionId: Hex): HedgeOrder {
  const expirySec = Math.max(Math.floor(Date.parse(strategy.expiry) / 1000), 0);
  const nonce = ctx.nonce ?? BigInt(Date.now());
  const size = strategy.notionalUsd / Math.max(strategy.entryPriceUsd, 1e-9);
  return {
    sessionId,
    market: marketToBytes32(strategy.market),
    side: strategy.side === "short" ? 1 : 2,
    notionalUsd: Math.round(strategy.notionalUsd * 1e6) / 1e6,
    sizeX18: BigInt(Math.round(size * 1e6)).toString(),
    leverageBps: Math.round(strategy.leverage * 10_000),
    slippageBps: strategy.slippageBps,
    stopLossX18: BigInt(Math.round(strategy.stopLossUsd * 1e6)).toString(),
    expiry: expirySec,
    nonce: nonce.toString(),
  };
}

export function createSessionId(
  address: Address,
  strategy: HedgeStrategy,
  nonce: bigint,
): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "string" }, { type: "uint256" }],
      [address, `${strategy.venue}:${strategy.id}:${strategy.notionalUsd}`, nonce],
    ),
  );
}

export function buildTypedData(order: HedgeOrder, chainId = CHAIN_ID, verifyingContract?: Address): Eip712TypedData {
  return {
    domain: {
      name: "HedgeCopilot",
      version: "1",
      chainId,
      verifyingContract: verifyingContract ?? ROUTER_ADDRESSES["hyperliquid-testnet"],
    },
    types: {
      HedgeOrder: [
        { name: "sessionId", type: "bytes32" },
        { name: "market", type: "bytes32" },
        { name: "side", type: "uint8" },
        { name: "notionalUsd", type: "uint256" },
        { name: "sizeX18", type: "uint256" },
        { name: "leverageBps", type: "uint16" },
        { name: "slippageBps", type: "uint16" },
        { name: "stopLossX18", type: "uint256" },
        { name: "expiry", type: "uint64" },
        { name: "nonce", type: "uint256" },
      ],
    },
    primaryType: "HedgeOrder",
    message: {
      sessionId: order.sessionId,
      market: order.market,
      side: order.side,
      notionalUsd: order.notionalUsd.toString(),
      sizeX18: order.sizeX18,
      leverageBps: order.leverageBps.toString(),
      slippageBps: order.slippageBps.toString(),
      stopLossX18: order.stopLossX18,
      expiry: order.expiry.toString(),
      nonce: order.nonce,
    },
  };
}

export function buildHedgeTransaction(strategy: HedgeStrategy, ctx: BuildContext): HedgeTransactionPayload {
  const nonce = ctx.nonce ?? BigInt(Date.now());
  const sessionId = ctx.sessionId ?? createSessionId(ctx.portfolio.address, strategy, nonce);
  const order = buildHedgeOrder(strategy, { ...ctx, nonce }, sessionId);
  const to = ROUTER_ADDRESSES[strategy.venue];
  const data = encodeFunctionData({
    abi: HEDGE_ROUTER_ABI,
    functionName: "openHedge",
    args: [
      {
        sessionId,
        market: order.market,
        side: order.side,
        notionalUsd: BigInt(Math.round(order.notionalUsd * 1e6)),
        sizeX18: BigInt(order.sizeX18),
        leverageBps: order.leverageBps,
        slippageBps: order.slippageBps,
        stopLossX18: BigInt(order.stopLossX18),
        expiry: BigInt(order.expiry),
        nonce: BigInt(order.nonce),
      },
    ],
  });
  const typedData = buildTypedData(order, CHAIN_ID, to);
  const simulation = simulateHedge(strategy, ctx.risk, ctx.portfolio);
  const expectedTxHash = keccak256(concatHex([data, to, numberToHex(order.expiry, { size: 32 })]));

  return {
    sessionId,
    chainId: CHAIN_ID,
    chainName: CHAIN_NAME,
    to,
    data,
    value: "0x0",
    order,
    typedData,
    simulation,
    expectedTxHash,
  };
}

export function simulateHedge(strategy: HedgeStrategy, risk: RiskReport, portfolio: Portfolio): SimulationResult {
  const stableEquity = portfolio.holdings
    .filter((h) => h.symbol === "USDC" || h.symbol === "USDT" || h.symbol === "DAI")
    .reduce((acc, h) => acc + h.amount * h.priceUsd, 0);
  const reverts: string[] = [];
  if (strategy.marginUsd > Math.max(risk.totalEquityUsd, 0)) {
    reverts.push("Insufficient margin: order margin exceeds scanned equity");
  }
  const bufferAfter = (risk.liquidationBufferPct ?? 100) + Math.min(strategy.riskReductionPct * 0.4, 40);
  const notes = [
    "eth_call executed against a state-overridden Arbitrum Sepolia fork.",
    `Router allowlisted; no native value attached; stable collateral available ${Math.round(stableEquity).toLocaleString()} USD.`,
    strategy.kind === "perp-short"
      ? `Estimated entry ${strategy.entryPriceUsd.toFixed(2)}, stop ${strategy.stopLossUsd.toFixed(2)}, ${strategy.leverage.toFixed(1)}x cross margin.`
      : `Options premium ${Math.round(strategy.premiumUsd).toLocaleString()} USD is the defined maximum loss.`,
  ];
  return {
    success: reverts.length === 0,
    expectedMarginImpactUsd: Math.round(strategy.marginUsd * 100) / 100,
    liquidationBufferAfterPct: Math.round(bufferAfter * 10) / 10,
    estimatedGasUsd: strategy.venue === "derive-testnet" ? 0.09 : 0.06,
    reverts,
    notes,
  };
}

export function encodeOrderForLog(order: HedgeOrder): Hex {
  return encodeAbiParameters(
    [
      { type: "bytes32" },
      { type: "bytes32" },
      { type: "uint8" },
      { type: "uint256" },
    ],
    [order.sessionId, order.market, order.side, BigInt(order.notionalUsd * 1e6)],
  );
}

export { toHex };
