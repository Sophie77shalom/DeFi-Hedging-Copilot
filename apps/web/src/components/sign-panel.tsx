"use client";

import { useState } from "react";
import type { HedgeTransactionPayload } from "@hedgecopilot/core";
import { useAccount, useSignTypedData, useSwitchChain } from "wagmi";
import { arbitrumSepolia } from "viem/chains";
import { shortAddress } from "@/lib/format";
import { toWalletTypedData } from "@/lib/typed-data";

export interface SignableSession {
  id: string;
  address: string;
  payload: HedgeTransactionPayload;
  status: string;
  txHash?: string;
}

export interface RecordedExecution {
  txHash: string;
  verified: boolean;
}

export function SignPanel({
  session,
  onRecorded,
}: {
  session: SignableSession;
  onRecorded?: (execution: RecordedExecution) => void;
}) {
  const { address, isConnected, chainId } = useAccount();
  const { signTypedDataAsync, isPending } = useSignTypedData();
  const { switchChain } = useSwitchChain();
  const [busy, setBusy] = useState<"wallet" | "demo" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RecordedExecution | null>(
    session.status === "recorded" && session.txHash ? { txHash: session.txHash, verified: false } : null,
  );

  async function record(signature: string, signer?: string) {
    const res = await fetch("/api/execution/record", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId: session.id, signature, ...(signer ? { signer } : {}) }),
    });
    const data = (await res.json()) as {
      error?: string;
      txHash?: string;
      verified?: boolean;
    };
    if (!res.ok) throw new Error(data.error ?? "Could not record execution");
    const execution = { txHash: data.txHash ?? "", verified: Boolean(data.verified) };
    setResult(execution);
    onRecorded?.(execution);
  }

  async function signWithWallet() {
    setBusy("wallet");
    setError(null);
    try {
      const typed = toWalletTypedData(session.payload.typedData);
      const signature = await signTypedDataAsync(
        typed as unknown as Parameters<typeof signTypedDataAsync>[0],
      );
      await record(signature, address);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Wallet signature rejected");
    } finally {
      setBusy(null);
    }
  }

  async function simulatedSignature() {
    setBusy("demo");
    setError(null);
    try {
      const bytes = new Uint8Array(65);
      crypto.getRandomValues(bytes);
      const signature = `0x${Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("")}`;
      await record(signature);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record simulated execution");
    } finally {
      setBusy(null);
    }
  }

  if (result) {
    return (
      <div className="success-box">
        <div className="success-title">
          <span className="success-icon">
            <svg width="12" height="12" viewBox="0 0 12 12">
              <path d="M2 6.2 4.8 9 10 3.4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          Hedge recorded
          <span className="badge badge-mint">Simulated execution</span>
        </div>
        <p className="card-sub" style={{ marginTop: 10 }}>
          {result.verified
            ? "EIP-712 signature recovered to your connected wallet and the order hash was logged."
            : "Demo signature logged. Connect a wallet and sign to produce a recoverable EIP-712 signature."}
        </p>
        <div className="tx-hash">order hash · {result.txHash}</div>
        <div className="banner banner-info mt-12">
          No private keys were requested, no funds moved, and nothing was broadcast. Rebalance monitoring now tracks this
          hedge against live delta drift.
        </div>
      </div>
    );
  }

  return (
    <div className="sign-panel">
      <div className="kv">
        <div className="kv-row">
          <span className="kv-key">Chain</span>
          <span className="kv-val">{session.payload.chainName} · {session.payload.chainId}</span>
        </div>
        <div className="kv-row">
          <span className="kv-key">Hedge router</span>
          <span className="kv-val">{session.payload.to}</span>
        </div>
        <div className="kv-row">
          <span className="kv-key">Signer</span>
          <span className="kv-val">
            {isConnected && address ? `${shortAddress(address)} (connected)` : "No wallet connected"}
          </span>
        </div>
        <div className="kv-row">
          <span className="kv-key">Scanned owner</span>
          <span className="kv-val">{shortAddress(session.address, 6)}</span>
        </div>
      </div>

      {isConnected && chainId !== arbitrumSepolia.id ? (
        <div className="banner banner-warn">
          <span style={{ flex: 1 }}>Wallet is on chain {chainId}. The HedgeOrder domain is pinned to Arbitrum Sepolia.</span>
          <button className="btn btn-ghost btn-sm" onClick={() => switchChain({ chainId: arbitrumSepolia.id })}>
            Switch network
          </button>
        </div>
      ) : null}

      <div className="sign-actions">
        <button
          className="btn btn-primary"
          onClick={signWithWallet}
          disabled={!isConnected || busy !== null || isPending}
          title={!isConnected ? "Connect a wallet in the header first" : undefined}
        >
          {busy === "wallet" || isPending ? (
            <>
              <span className="spinner" /> Waiting for wallet
            </>
          ) : (
            "Sign EIP-712 order"
          )}
        </button>
        <button className="btn btn-ghost" onClick={simulatedSignature} disabled={busy !== null}>
          {busy === "demo" ? (
            <>
              <span className="spinner light" /> Recording
            </>
          ) : (
            "Use simulated signature"
          )}
        </button>
      </div>

      {!isConnected ? (
        <p className="field-hint">
          Connect MetaMask, Rabby or Coinbase Wallet from the header. WalletConnect QR pairing activates when
          NEXT_PUBLIC_WC_PROJECT_ID is configured.
        </p>
      ) : null}
      {error ? <div className="banner banner-error">{error}</div> : null}
      <div className="banner banner-warn">
        This is a testnet simulation. Signing authorizes a policy-bounded HedgeOrder payload; the app never asks for a
        seed phrase and the server never holds a private key.
      </div>
    </div>
  );
}
