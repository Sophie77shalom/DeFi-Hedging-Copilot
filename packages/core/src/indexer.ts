import { getAddress, isAddress } from "viem";
import type {
  Address,
  AssetSymbol,
  IndexerResult,
  LendingPosition,
  LpPosition,
  Portfolio,
  PriceMap,
  ScanOptions,
  SpotHolding,
} from "./types";
import { DEFAULT_PRICES, priceOf } from "./constants";
import { liquidityForAmounts, priceToTick, tickToSqrtPrice } from "./math/lp";

const LOG_1_0001 = Math.log(1.0001);

export interface PresetWallet {
  id: string;
  address: Address;
  label: string;
  description: string;
  tags: string[];
}

interface PresetTemplate {
  label: string;
  description: string;
  tags: string[];
  build: (prices: PriceMap) => {
    holdings: SpotHolding[];
    lps: LpPosition[];
    lending: LendingPosition[];
  };
}

function hold(symbol: AssetSymbol, amount: number, prices: PriceMap, location = "Wallet"): SpotHolding {
  return { symbol, amount, priceUsd: priceOf(prices, symbol), location };
}

interface LpSeed {
  id: string;
  protocol: LpPosition["protocol"];
  pair: [AssetSymbol, AssetSymbol];
  feeTierBps: number;
  rangePct: number;
  amount0: number;
  amount1: number;
  prices: PriceMap;
  currentPriceRatio?: number;
  tickOffsetPct?: number;
}

export function makeLp(seed: LpSeed): LpPosition {
  const price0 = priceOf(seed.prices, seed.pair[0]);
  const price1 = priceOf(seed.prices, seed.pair[1]);
  const ratio = seed.currentPriceRatio ?? price0 / Math.max(price1, 1e-9);
  const currentTick = Math.floor(priceToTick(ratio));
  const halfWidthTicks = Math.log(1 + seed.rangePct / 100) / LOG_1_0001;
  const tickLower = Math.floor(currentTick - halfWidthTicks);
  const tickUpper = Math.ceil(currentTick + halfWidthTicks);
  const sqrtP = tickToSqrtPrice(currentTick);
  const sqrtA = tickToSqrtPrice(tickLower);
  const sqrtB = tickToSqrtPrice(tickUpper);
  const liquidity = liquidityForAmounts(seed.amount0, seed.amount1, sqrtP, sqrtA, sqrtB);
  return {
    id: seed.id,
    protocol: seed.protocol,
    pair: seed.pair,
    feeTierBps: seed.feeTierBps,
    tickLower,
    tickUpper,
    currentTick,
    liquidity,
    initialAmount0: seed.amount0,
    initialAmount1: seed.amount1,
    price0Usd: price0,
    price1Usd: price1,
  };
}

const TEMPLATES: Record<PresetWallet["id"], PresetTemplate> = {
  "whale-eth-lp": {
    label: "Whale · ETH/USDC LP",
    description: "~$1.7M book: idle ETH, a concentrated ETH/USDC position, and an Aave carry trade.",
    tags: ["ETH long", "Aave loop", "Concentrated LP"],
    build: (prices) => ({
      holdings: [hold("ETH", 96, prices), hold("USDC", 640_000, prices)],
      lps: [
        makeLp({
          id: "lp-eth-usdc-whale",
          protocol: "uniswap-v3",
          pair: ["ETH", "USDC"],
          feeTierBps: 5,
          rangePct: 28,
          amount0: 62,
          amount1: 186_000,
          prices,
        }),
      ],
      lending: [
        {
          id: "aave-eth-debt-whale",
          protocol: "aave-v3",
          collateralSymbol: "ETH",
          collateralAmount: 240,
          collateralPriceUsd: priceOf(prices, "ETH"),
          debtSymbol: "USDC",
          debtAmount: 380_000,
          liquidationThresholdBps: 8250,
          borrowAprPct: 4.8,
        },
      ],
    }),
  },
  "btc-treasury": {
    label: "BTC treasury",
    description: "Single-asset BTC holder with a modest stablecoin buffer and a small leveraged position.",
    tags: ["BTC long", "Low LP", "Liquidation risk"],
    build: (prices) => ({
      holdings: [hold("BTC", 9.5, prices), hold("USDC", 250_000, prices)],
      lps: [],
      lending: [
        {
          id: "aave-btc-debt",
          protocol: "aave-v3",
          collateralSymbol: "BTC",
          collateralAmount: 2.5,
          collateralPriceUsd: priceOf(prices, "BTC"),
          debtSymbol: "USDC",
          debtAmount: 120_000,
          liquidationThresholdBps: 7800,
          borrowAprPct: 5.4,
        },
      ],
    }),
  },
  "stable-yield": {
    label: "Stablecoin yield",
    description: "Mostly stables with a small idle ETH sleeve. Delta is near zero.",
    tags: ["Delta neutral", "Stables", "Low risk"],
    build: (prices) => ({
      holdings: [
        hold("USDC", 780_000, prices),
        hold("USDT", 140_000, prices),
        hold("ETH", 6, prices),
      ],
      lps: [],
      lending: [],
    }),
  },
  "degen-arb": {
    label: "Degen ARB LP",
    description: "High-beta ARB spot plus a tight range LP and an ETH-collateralized loan.",
    tags: ["ARB long", "Narrow range", "High beta"],
    build: (prices) => ({
      holdings: [hold("ARB", 92_000, prices), hold("ETH", 14, prices)],
      lps: [
        makeLp({
          id: "lp-arb-usdc-degen",
          protocol: "uniswap-v3",
          pair: ["ARB", "USDC"],
          feeTierBps: 30,
          rangePct: 12,
          amount0: 55_000,
          amount1: 38_000,
          prices,
        }),
      ],
      lending: [
        {
          id: "aave-eth-debt-degen",
          protocol: "aave-v3",
          collateralSymbol: "ETH",
          collateralAmount: 12,
          collateralPriceUsd: priceOf(prices, "ETH"),
          debtSymbol: "USDC",
          debtAmount: 22_000,
          liquidationThresholdBps: 8250,
          borrowAprPct: 4.9,
        },
      ],
    }),
  },
  "range-trader": {
    label: "Range trader",
    description: "Tight ETH/USDC range position with a directional ETH bag and light leverage.",
    tags: ["ETH long", "Tight range", "Carry"],
    build: (prices) => ({
      holdings: [hold("ETH", 48, prices), hold("USDC", 120_000, prices)],
      lps: [
        makeLp({
          id: "lp-eth-usdc-range",
          protocol: "uniswap-v3",
          pair: ["ETH", "USDC"],
          feeTierBps: 5,
          rangePct: 6,
          amount0: 30,
          amount1: 93_000,
          prices,
        }),
      ],
      lending: [
        {
          id: "aave-eth-debt-range",
          protocol: "aave-v3",
          collateralSymbol: "ETH",
          collateralAmount: 6,
          collateralPriceUsd: priceOf(prices, "ETH"),
          debtSymbol: "USDC",
          debtAmount: 10_000,
          liquidationThresholdBps: 8250,
          borrowAprPct: 4.8,
        },
      ],
    }),
  },
};

export const PRESET_WALLETS: PresetWallet[] = [
  preset("whale-eth-lp", getAddress("0x8Ba1f109551bD432803012645Ac136ddd64DBA72")),
  preset("btc-treasury", getAddress("0x1F98431c8aD98523631AE4a59f267346ea31F984")),
  preset("stable-yield", getAddress("0x47ac0Fb4F2D84898e4D9E7b4DaB3C24507a6D503")),
  preset("degen-arb", getAddress("0x220866B1A2219f40e72f5c628B65D54268cA3A9D")),
  preset("range-trader", getAddress("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045")),
];

function preset(id: string, address: Address): PresetWallet {
  const template = TEMPLATES[id]!;
  return {
    id,
    address,
    label: template.label,
    description: template.description,
    tags: template.tags,
  };
}

export function findPresetById(id: string | undefined): PresetWallet | undefined {
  if (!id) return undefined;
  return PRESET_WALLETS.find((p) => p.id === id);
}

export function findPresetByAddress(address: string): PresetWallet | undefined {
  return PRESET_WALLETS.find((p) => p.address.toLowerCase() === address.toLowerCase());
}

function hashSeed(input: string): () => number {
  let h = 1779033703 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    h = Math.imul(h ^ input.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildPortfolioFor(
  id: string,
  address: Address,
  prices: PriceMap,
  source: Portfolio["source"],
  labelOverride?: string,
): Portfolio {
  const template = TEMPLATES[id] ?? TEMPLATES["whale-eth-lp"]!;
  const body = template.build(prices);
  return {
    address,
    label: labelOverride ?? template.label,
    scannedAt: new Date().toISOString(),
    source,
    chainId: 421_614,
    chainName: "Arbitrum Sepolia",
    holdings: body.holdings,
    lps: body.lps,
    lending: body.lending,
    prices,
  };
}

function scaledPortfolio(base: Portfolio, address: Address, rand: () => number, id: string): Portfolio {
  const scale = 0.45 + rand() * 1.35;
  const holdings = base.holdings.map((h) => ({ ...h, amount: h.amount * scale }));
  const lps = base.lps.map((lp) => {
    const amount0 = (lp.initialAmount0 ?? 0) * scale;
    const amount1 = (lp.initialAmount1 ?? 0) * scale;
    return makeLp({
      id: `${lp.id}-${id}`,
      protocol: lp.protocol,
      pair: lp.pair,
      feeTierBps: lp.feeTierBps,
      rangePct: 10 + Math.floor(rand() * 30),
      amount0,
      amount1,
      prices: base.prices,
    });
  });
  const lending = base.lending.map((l) => ({
    ...l,
    collateralAmount: l.collateralAmount * scale,
    debtAmount: l.debtAmount * scale,
  }));
  return {
    ...base,
    address,
    label: `Indexed wallet · ${address.slice(0, 6)}…${address.slice(-4)}`,
    holdings,
    lps,
    lending,
    source: "mock",
  };
}

interface RpcHoldingResult {
  holdings: SpotHolding[];
  blockNumber: number;
}

const RPC_TOKENS: { address: string; symbol: "WETH" | "USDC"; decimals: number }[] = [
  { address: "0x980B62Da83eFf3D4576C647993b0c1D7faf17c73", symbol: "WETH", decimals: 18 },
  { address: "0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d", symbol: "USDC", decimals: 6 },
];

async function rpcRequest<T>(url: string, method: string, params: unknown[], timeoutMs = 3500): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`RPC ${method} returned HTTP ${res.status}`);
  const json = (await res.json()) as { result?: T; error?: { message?: string } };
  if (json.error) throw new Error(json.error.message ?? "RPC error");
  if (json.result === undefined) throw new Error(`RPC ${method} returned no result`);
  return json.result;
}

async function readRpcHoldings(address: Address, rpcUrl: string, prices: PriceMap): Promise<RpcHoldingResult | null> {
  const blockHex = await rpcRequest<string>(rpcUrl, "eth_blockNumber", []);
  const balanceHex = await rpcRequest<string>(rpcUrl, "eth_getBalance", [address, "latest"]);
  const holdings: SpotHolding[] = [];
  const native = Number(BigInt(balanceHex)) / 1e18;
  if (native > 0.000001) holdings.push(hold("ETH", native, prices, "Arbitrum Sepolia"));

  for (const token of RPC_TOKENS) {
    const data = `0x70a08231${address.slice(2).padStart(64, "0")}`;
    const res = await rpcRequest<string>(rpcUrl, "eth_call", [{ to: token.address, data }, "latest"]);
    const amount = Number(BigInt(res)) / 10 ** token.decimals;
    if (amount > 0) {
      const symbol: AssetSymbol = token.symbol === "WETH" ? "ETH" : token.symbol;
      holdings.push(hold(symbol, amount, prices, symbol === "USDC" ? "Wallet (USDC)" : "Wrapped"));
    }
  }
  return { holdings, blockNumber: Number(BigInt(blockHex)) };
}

/**
 * Deterministic, credential-free position scan. When an RPC URL is supplied it
 * reads live native/token balances and degrades gracefully to the mock indexer.
 */
export async function scanPortfolio(address: string, options: ScanOptions = {}): Promise<IndexerResult> {
  if (!isAddress(address, { strict: false })) {
    throw new Error("Invalid EVM address: expected 0x-prefixed 20-byte hex");
  }
  const checksummed = getAddress(address);
  const prices: PriceMap = { ...DEFAULT_PRICES, ...(options.prices ?? {}) };
  const warnings: string[] = [];
  const presetById = findPresetById(options.presetId);
  const preset = presetById ?? findPresetByAddress(checksummed);
  const mockId = preset?.id ?? PRESET_WALLETS[0]!.id;

  if (options.mode !== "mock" && options.rpcUrl) {
    try {
      const result = await readRpcHoldings(checksummed, options.rpcUrl, prices);
      if (result && result.holdings.length > 0) {
        const mockBody = buildPortfolioFor(mockId, checksummed, prices, "rpc", preset?.label ?? "Live wallet");
        const portfolio: Portfolio = {
          ...mockBody,
          source: "rpc",
          label: preset?.label ?? "Live wallet",
          holdings: result.holdings,
          lps: [],
          lending: [],
        };
        warnings.push(
          `Read live balances at block ${result.blockNumber}. LP tick discovery needs a subgraph, so no LP legs are shown for live wallets.`,
        );
        return { portfolio, warnings };
      }
      warnings.push("RPC returned zero balances; using the deterministic indexed profile.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      warnings.push(`RPC read failed (${message}); falling back to deterministic indexer.`);
    }
  }

  if (preset) {
    const portfolio = buildPortfolioFor(preset.id, checksummed, prices, "mock");
    return { portfolio, warnings };
  }

  const rand = hashSeed(checksummed.toLowerCase());
  const templateId = PRESET_WALLETS[Math.floor(rand() * PRESET_WALLETS.length)]!.id;
  const base = buildPortfolioFor(templateId, checksummed, prices, "mock");
  const portfolio = scaledPortfolio(base, checksummed, rand, templateId);
  warnings.push("No RPC configured or wallet has no indexed positions; showing a deterministic synthetic portfolio.");
  portfolio.degradedReason = warnings[warnings.length - 1];
  return { portfolio, warnings };
}
