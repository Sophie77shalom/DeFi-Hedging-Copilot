import { describe, expect, it } from "vitest";
import { blackScholesPrice, normalCdf, optionPayoff } from "@hedgecopilot/core";

describe("normalCdf", () => {
  it("matches known quantiles", () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 8);
    expect(normalCdf(1)).toBeCloseTo(0.8413, 3);
    expect(normalCdf(-1)).toBeCloseTo(0.1587, 3);
    expect(normalCdf(-8)).toBeLessThan(1e-10);
    expect(normalCdf(8)).toBeGreaterThan(0.999999);
  });
});

describe("blackScholesPrice", () => {
  const spot = 100;
  const years = 0.25;
  const volPct = 60;

  it("produces positive prices", () => {
    expect(blackScholesPrice("call", spot, 100, years, volPct)).toBeGreaterThan(0);
    expect(blackScholesPrice("put", spot, 100, years, volPct)).toBeGreaterThan(0);
  });

  it("satisfies rate-free put-call parity", () => {
    const strike = 110;
    const call = blackScholesPrice("call", spot, strike, years, volPct);
    const put = blackScholesPrice("put", spot, strike, years, volPct);
    expect(call - put).toBeCloseTo(spot - strike, 6);
  });

  it("prices deeper out-of-the-money puts cheaper", () => {
    const near = blackScholesPrice("put", spot, 95, years, volPct);
    const far = blackScholesPrice("put", spot, 70, years, volPct);
    expect(far).toBeLessThan(near);
  });

  it("increases with volatility", () => {
    const calm = blackScholesPrice("put", spot, 90, years, 30);
    const wild = blackScholesPrice("put", spot, 90, years, 90);
    expect(wild).toBeGreaterThan(calm);
  });

  it("converges to intrinsic value as expiry approaches", () => {
    const itmPut = blackScholesPrice("put", 80, 100, 1e-7, volPct);
    const otmPut = blackScholesPrice("put", 120, 100, 1e-7, volPct);
    expect(itmPut).toBeCloseTo(20, 1);
    expect(otmPut).toBeCloseTo(0, 1);
  });
});

describe("optionPayoff", () => {
  it("pays put intrinsic value only below the strike", () => {
    expect(optionPayoff("put", 80, 100)).toBe(20);
    expect(optionPayoff("put", 120, 100)).toBe(0);
  });

  it("pays call intrinsic value only above the strike", () => {
    expect(optionPayoff("call", 120, 100)).toBe(20);
    expect(optionPayoff("call", 80, 100)).toBe(0);
  });
});
