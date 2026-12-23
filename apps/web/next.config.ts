import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@hedgecopilot/core", "@hedgecopilot/ai"],
  poweredByHeader: false,
  webpack(config) {
    // wagmi's connector barrel statically resolves the optional SDK behind
    // every connector. We only use injected + WalletConnect, so stub the rest.
    config.resolve.alias = {
      ...config.resolve.alias,
      "@base-org/account": false,
      "@coinbase/wallet-sdk": false,
      "cbw-sdk": false,
      "@metamask/sdk": false,
      porto: false,
    };
    return config;
  },
};

export default nextConfig;
