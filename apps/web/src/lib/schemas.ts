import { z } from "zod";

export const addressSchema = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/, "Expected a 0x-prefixed 20-byte EVM address");

export const presetIdSchema = z.string().min(1).max(48).optional();

export const marketSymbolSchema = z
  .enum(["ETH", "BTC", "SOL", "ARB", "OP", "AVAX", "wstETH"])
  .optional();

export const strategyKindSchema = z.enum(["perp-short", "protective-put", "put-collar"]);

export const venueSchema = z.enum(["hyperliquid-testnet", "gmx-v2-testnet", "derive-testnet"]);

export const scanSchema = z.object({
  address: addressSchema,
  presetId: presetIdSchema,
  mode: z.enum(["auto", "mock"]).optional(),
});

export const recommendSchema = z.object({
  address: addressSchema,
  presetId: presetIdSchema,
  marketSymbol: marketSymbolSchema,
  horizonDays: z.number().int().min(7).max(90).optional(),
  hedgeRatio: z.number().min(0.05).max(1).optional(),
  explain: z.boolean().optional(),
});

export const payoffSchema = z.object({
  address: addressSchema.optional(),
  presetId: presetIdSchema,
  kind: z.enum(["unhedged", "perp-short", "protective-put", "put-collar"]).optional(),
  marketSymbol: marketSymbolSchema,
  secondaryShockPct: z.number().min(-40).max(40).optional(),
  horizonDays: z.number().int().min(7).max(90).optional(),
  hedgeRatio: z.number().min(0.05).max(1).optional(),
  volPct: z.number().min(10).max(200).optional(),
});

export const draftPolicySchema = z.object({
  maxLeverage: z.number().min(1).max(10),
  maxDeltaHedgeRatio: z.number().min(0.1).max(1.5),
  maxSlippageBps: z.number().int().min(1).max(500),
  maxNotionalUsd: z.number().min(1000).max(100_000_000),
  minExpiryDays: z.number().int().min(1).max(60),
  maxExpiryDays: z.number().int().min(1).max(365),
  allowedVenues: z.array(venueSchema).min(1),
  requireStopLoss: z.boolean(),
  maxOpenPositions: z.number().int().min(1).max(50),
});

export const buildTxSchema = z.object({
  address: addressSchema,
  presetId: presetIdSchema,
  strategyId: z.string().min(3).max(120),
  horizonDays: z.number().int().min(7).max(90).optional(),
  hedgeRatio: z.number().min(0.05).max(1).optional(),
  marketSymbol: marketSymbolSchema,
  volPct: z.number().min(10).max(200).optional(),
  dryRun: z.boolean().optional(),
  draftPolicy: draftPolicySchema.partial().optional(),
});

export const recordSchema = z.object({
  sessionId: z.string().regex(/^0x[0-9a-fA-F]{64}$/, "Expected a 32-byte session id"),
  signature: z.string().regex(/^0x[0-9a-fA-F]{130}$/, "Expected a 65-byte signature"),
  signer: addressSchema.optional(),
});

export const policySchema = z.object({
  maxLeverage: z.number().min(1).max(10),
  maxDeltaHedgeRatio: z.number().min(0.1).max(1.5),
  maxSlippageBps: z.number().int().min(1).max(500),
  maxNotionalUsd: z.number().min(1000).max(100_000_000),
  minExpiryDays: z.number().int().min(1).max(60),
  maxExpiryDays: z.number().int().min(1).max(365),
  allowedVenues: z.array(venueSchema).min(1),
  requireStopLoss: z.boolean(),
  maxOpenPositions: z.number().int().min(1).max(50),
  allowedTargets: z.array(addressSchema).max(20).optional(),
});
