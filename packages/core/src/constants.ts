import type { AssetSymbol, PriceMap } from "./types";

export const DEFAULT_PRICES: PriceMap = {
  ETH: 3120,
  BTC: 96400,
  SOL: 188,
  ARB: 0.71,
  OP: 1.62,
  AVAX: 27.4,
  USDC: 1,
  USDT: 1,
  DAI: 1,
  wstETH: 3630,
};

export const VOLATILE_SYMBOLS: AssetSymbol[] = ["ETH", "BTC", "SOL", "ARB", "OP", "AVAX", "wstETH"];

export const STABLE_SYMBOLS: AssetSymbol[] = ["USDC", "USDT", "DAI"];

export function isVolatile(symbol: AssetSymbol): boolean {
  return VOLATILE_SYMBOLS.includes(symbol);
}

export function isStable(symbol: AssetSymbol): boolean {
  return STABLE_SYMBOLS.includes(symbol);
}

export function priceOf(prices: PriceMap, symbol: AssetSymbol): number {
  return prices[symbol] ?? 0;
}

/** Annualized base volatility assumption per asset, percent. */
export const BASE_VOL_PCT: Record<AssetSymbol, number> = {
  ETH: 62,
  BTC: 48,
  SOL: 88,
  ARB: 95,
  OP: 90,
  AVAX: 84,
  wstETH: 58,
  USDC: 0,
  USDT: 0,
  DAI: 0,
};

export function dominantVolatileSymbol(
  exposures: { symbol: AssetSymbol; notionalUsd: number }[],
): AssetSymbol {
  let best: AssetSymbol = "ETH";
  let bestNotional = 0;
  for (const e of exposures) {
    if (!isVolatile(e.symbol)) continue;
    if (Math.abs(e.notionalUsd) > bestNotional) {
      bestNotional = Math.abs(e.notionalUsd);
      best = e.symbol;
    }
  }
  return best;
}

export const MARKET_BY_SYMBOL: Record<string, string> = {
  ETH: "ETH-PERP",
  BTC: "BTC-PERP",
  SOL: "SOL-PERP",
  ARB: "ARB-PERP",
  OP: "OP-PERP",
  AVAX: "AVAX-PERP",
  wstETH: "ETH-PERP",
};
