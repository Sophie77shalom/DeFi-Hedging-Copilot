import type { Eip712TypedData } from "@hedgecopilot/core";

/**
 * EIP-712 payloads travel as JSON with decimal strings, but wallets expect
 * uint fields as bigint/number. Returns a viem-compatible typed-data object.
 */
export function toWalletTypedData(typedData: Eip712TypedData) {
  const message = typedData.message;
  return {
    domain: typedData.domain,
    types: typedData.types,
    primaryType: typedData.primaryType,
    message: {
      sessionId: message.sessionId,
      market: message.market,
      side: Number(message.side),
      notionalUsd: BigInt(message.notionalUsd),
      sizeX18: BigInt(message.sizeX18),
      leverageBps: Number(message.leverageBps),
      slippageBps: Number(message.slippageBps),
      stopLossX18: BigInt(message.stopLossX18),
      expiry: BigInt(message.expiry),
      nonce: BigInt(message.nonce),
    },
  };
}

export type WalletTypedData = ReturnType<typeof toWalletTypedData>;
