"use client";

import { useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider, createConfig, http } from "wagmi";
import { arbitrumSepolia, baseSepolia } from "viem/chains";
import { injected, walletConnect } from "wagmi/connectors";

const projectId = process.env.NEXT_PUBLIC_WC_PROJECT_ID;

function buildConfig() {
  const connectors = [
    injected({ shimDisconnect: true }),
    ...(projectId
      ? [
          walletConnect({
            projectId,
            showQrModal: true,
            metadata: {
              name: "DeFi Hedging Copilot",
              description: "Non-custodial LP hedging copilot — simulation mode",
              url: "https://defi-hedging-copilot.local",
              icons: [],
            },
          }),
        ]
      : []),
  ];
  return createConfig({
    chains: [arbitrumSepolia, baseSepolia],
    connectors,
    transports: {
      [arbitrumSepolia.id]: http(),
      [baseSepolia.id]: http(),
    },
    ssr: true,
  });
}

let cachedConfig: ReturnType<typeof buildConfig> | undefined;

export function Providers({ children }: { children: ReactNode }) {
  const [config] = useState(() => {
    cachedConfig ??= buildConfig();
    return cachedConfig;
  });
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 },
        },
      }),
  );

  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </WagmiProvider>
  );
}
