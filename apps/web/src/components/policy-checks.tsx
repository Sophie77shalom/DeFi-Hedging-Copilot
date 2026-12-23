import type { PolicyVerdict } from "@hedgecopilot/core";

function CheckIcon({ pass }: { pass: boolean }) {
  return (
    <span className={`check-icon`} aria-hidden>
      {pass ? (
        <svg width="10" height="10" viewBox="0 0 10 10">
          <path d="M1.5 5.2 4 7.6 8.6 2.4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <svg width="9" height="9" viewBox="0 0 10 10">
          <path d="M2 2l6 6M8 2 2 8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      )}
    </span>
  );
}

export function PolicyChecks({ verdict, compact = false }: { verdict: PolicyVerdict; compact?: boolean }) {
  const visible = compact ? verdict.checks.slice(0, 5) : verdict.checks;
  return (
    <div className="checklist" role="list" aria-label="Policy firewall checks">
      {visible.map((check) => (
        <div key={check.id} className={`check ${check.passed ? "pass" : "fail"}`} role="listitem">
          <CheckIcon pass={check.passed} />
          <div className="check-main">
            <div className="check-name">{check.label}</div>
            <div className="check-detail">{check.detail}</div>
            {!compact ? <div className="check-id">{check.id}</div> : null}
          </div>
          <span className={`badge ${check.passed ? "badge-mint" : "badge-red"}`} style={{ height: 20 }}>
            {check.passed ? "Pass" : "Blocked"}
          </span>
        </div>
      ))}
    </div>
  );
}
