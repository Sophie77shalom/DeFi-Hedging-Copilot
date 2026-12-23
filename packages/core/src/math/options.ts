export type OptionType = "put" | "call";

/** Abramowitz & Stegun 26.2.17, |error| < 7.5e-8. */
export function normalCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const expTerm = Math.exp((-x * x) / 2);
  const poly =
    0.319381530 * t -
    0.356563782 * t ** 2 +
    1.781477937 * t ** 3 -
    1.821255978 * t ** 4 +
    1.330274429 * t ** 5;
  const cdf = 1 - (expTerm / Math.sqrt(2 * Math.PI)) * poly;
  return x >= 0 ? cdf : 1 - cdf;
}

/**
 * Black-Scholes price without interest or dividends (rate-free crypto perp
 * collateral model). volPct and horizon are annualized percent / years.
 */
export function blackScholesPrice(
  type: OptionType,
  spot: number,
  strike: number,
  years: number,
  volPct: number,
): number {
  if (!(spot > 0) || !(strike > 0)) return 0;
  if (years <= 0 || volPct <= 0) {
    return type === "put" ? Math.max(strike - spot, 0) : Math.max(spot - strike, 0);
  }
  const vol = volPct / 100;
  const sigmaT = vol * Math.sqrt(years);
  const d1 = (Math.log(spot / strike) + 0.5 * vol * vol * years) / sigmaT;
  const d2 = d1 - sigmaT;
  if (type === "put") {
    return Math.max(strike * normalCdf(-d2) - spot * normalCdf(-d1), 0);
  }
  return Math.max(spot * normalCdf(d1) - strike * normalCdf(d2), 0);
}

export function optionPayoff(type: OptionType, spot: number, strike: number): number {
  return type === "put" ? Math.max(strike - spot, 0) : Math.max(spot - strike, 0);
}
