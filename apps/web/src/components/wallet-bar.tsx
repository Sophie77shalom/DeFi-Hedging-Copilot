"use client";

import { useEffect, useRef, useState } from "react";
import { useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { arbitrumSepolia } from "viem/chains";
import { shortAddress } from "@/lib/format";

export function WalletBar() {
  const { address, isConnected, chainId } = useAccount();
  const { connectors, connectAsync, isPending, error } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain } = useSwitchChain();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  if (isConnected && address) {
    return (
      <div className="wallet" ref={ref}>
        <button className="btn btn-ghost btn-sm wallet-btn" onClick={() => setOpen((v) => !v)}>
          <span className={`dot ${chainId === arbitrumSepolia.id ? "dot-mint" : "dot-amber"}`} />
          <span className="mono">{shortAddress(address)}</span>
        </button>
        {open ? (
          <div className="popover">
            <div className="popover-line">
              <span className="muted">Network</span>
              <span className="mono">{chainId === arbitrumSepolia.id ? "Arbitrum Sepolia" : `Chain ${chainId ?? "?"}`}</span>
            </div>
            {chainId !== arbitrumSepolia.id ? (
              <button className="btn btn-ghost btn-sm popover-action" onClick={() => switchChain({ chainId: arbitrumSepolia.id })}>
                Switch to Arbitrum Sepolia
              </button>
            ) : null}
            <button className="btn btn-ghost btn-sm popover-action" onClick={() => { disconnect(); setOpen(false); }}>
              Disconnect
            </button>
            <p className="popover-note">Signing is simulation-only. The copilot never requests private keys or seed phrases.</p>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="wallet" ref={ref}>
      <button className="btn btn-primary btn-sm wallet-btn" onClick={() => setOpen((v) => !v)}>
        Connect wallet
      </button>
      {open ? (
        <div className="popover">
          {connectors.length === 0 ? <p className="popover-note">No injected wallet detected.</p> : null}
          {connectors.map((connector) => (
            <button
              key={connector.uid}
              className="wallet-option"
              disabled={isPending}
              onClick={async () => {
                try {
                  await connectAsync({ connector });
                  setOpen(false);
                } catch {
                  /* error surfaced below */
                }
              }}
            >
              <span>{connector.name}</span>
              <span className="muted mono">{connector.type}</span>
            </button>
          ))}
          {!process.env.NEXT_PUBLIC_WC_PROJECT_ID ? (
            <p className="popover-note">Set NEXT_PUBLIC_WC_PROJECT_ID to enable WalletConnect QR pairing.</p>
          ) : null}
          {error ? <p className="popover-error">{error.message}</p> : null}
          <p className="popover-note">Read-only mode works without a wallet. Connect only to sign simulated hedge payloads.</p>
        </div>
      ) : null}
    </div>
  );
}
