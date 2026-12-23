"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { WalletBar } from "./wallet-bar";

const NAV = [
  { href: "/", label: "Scanner" },
  { href: "/copilot", label: "Copilot" },
  { href: "/simulator", label: "Simulator" },
  { href: "/positions", label: "Positions" },
  { href: "/policy", label: "Policy" },
];

export function SiteHeader() {
  const pathname = usePathname();
  return (
    <header className="site-header">
      <div className="shell header-inner">
        <Link href="/" className="brand" aria-label="DeFi Hedging Copilot home">
          <span className="brand-mark" aria-hidden>
            <svg viewBox="0 0 32 32" width="26" height="26">
              <defs>
                <linearGradient id="brandGradient" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#6ee7b7" />
                  <stop offset="1" stopColor="#22d3ee" />
                </linearGradient>
              </defs>
              <path d="M16 3 27 8v8c0 6-5 10.5-11 13C10 26.5 5 22 5 16V8l11-5Z" fill="none" stroke="url(#brandGradient)" strokeWidth="1.8" />
              <path d="M11 16.5l3.4 3.4L21 12" fill="none" stroke="url(#brandGradient)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="brand-text">
            <span className="brand-name">HedgeCopilot</span>
            <span className="brand-sub mono">RISK TERMINAL</span>
          </span>
        </Link>

        <nav className="nav" aria-label="Primary">
          {NAV.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link key={item.href} href={item.href} className={`nav-link ${active ? "active" : ""}`}>
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="header-actions">
          <span className="network-pill mono">
            <span className="dot dot-mint" />
            421614 · SEPOLIA
          </span>
          <WalletBar />
        </div>
      </div>
    </header>
  );
}
