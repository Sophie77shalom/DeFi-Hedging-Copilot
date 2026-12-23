import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="shell footer-inner">
        <div>
          <div className="brand-name small">HedgeCopilot</div>
          <p className="muted small">
            Testnet simulation first. No custody, no private keys, no blind signing.
          </p>
        </div>
        <div className="footer-links mono">
          <Link href="/policy">Policy firewall</Link>
          <Link href="/api/health">Health</Link>
          <a href="https://github.com" target="_blank" rel="noreferrer">
            DeFi Hackathon 2026
          </a>
        </div>
      </div>
    </footer>
  );
}
