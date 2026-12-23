import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "@/components/providers";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

export const metadata: Metadata = {
  title: "DeFi Hedging Copilot — Non-custodial LP risk terminal",
  description:
    "Scan LP positions, model impermanent loss, and sign policy-bounded hedge payloads without giving up custody. Built for DeFi Hackathon 2026.",
  icons: [{ rel: "icon", url: "/icon.svg" }],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <SiteHeader />
          <main>{children}</main>
          <SiteFooter />
        </Providers>
      </body>
    </html>
  );
}
