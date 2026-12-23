# DeFi Hedging Copilot

**An autonomous, non-custodial risk copilot for DeFi LPs.** Scan a portfolio, see your true delta and impermanent-loss exposure, and stage a policy-bounded hedge in about 60 seconds — then sign an EIP-712 order from your own wallet. Nothing is ever custodied, and the server never sees a private key.

```
risk scan  →  AI strategy  →  payoff simulation  →  deterministic policy firewall  →  wallet signature
                                                              │
                                                   blocked? no signable payload
```

The copilot runs with **zero API keys** and no RPC: a deterministic indexer ships five realistic demo portfolios, and a deterministic strategy engine produces the same numbers on every run. Optional integrations (OpenAI-compatible LLM, Arbitrum Sepolia RPC, Upstash Redis, WalletConnect Cloud) only add polish.

---

## Hackathon scope

| Requirement | Status | Where |
| --- | --- | --- |
| Autonomous risk monitoring | ✅ Deterministic delta, IL, health-factor and 9-point shock grid | `packages/core/src/math/risk.ts` |
| Strategy intelligence | ✅ Ranked perp short / protective put / put collar with cost + score | `packages/core/src/strategy.ts` |
| LLM explainer with safe fallback | ✅ Sanitized prompt, 8s timeout, deterministic narration without a key | `packages/ai/src/explain.ts` |
| Deterministic policy firewall | ✅ 11 blocker checks, recomputed server-side on every build | `packages/core/src/policy.ts` |
| Simulation-first execution | ✅ Unsigned EIP-712 typed data + ABI calldata, no broadcast | `packages/core/src/calldata.ts` |
| Wallet UX | ✅ wagmi + viem, injected + WalletConnect, simulated signature path | `apps/web/src/components/sign-panel.tsx` |
| Drift monitoring / rebalancing | ✅ Drift cron queues re-staged notionals above a 15% band | `apps/web/src/app/api/jobs/rebalance-check/route.ts` |
| Tests + reproducible build | ✅ Vitest across core, ai and route handlers | `packages/*/tests`, `apps/web/tests` |

---

## Monorepo layout

```
.
├── apps/web                  Next.js 15 App Router (React 19)
│   └── src
│       ├── app               Pages + route handlers
│       │   ├── page.tsx                 /          live risk scanner + presets
│       │   ├── copilot/                 /copilot   60-second guided hedge flow
│       │   ├── copilot/[session]/       /copilot/<id>  shareable session review
│       │   ├── simulator/               /simulator credential-free stress tester
│       │   ├── positions/               /positions active hedges + drift + history
│       │   ├── policy/                  /policy    guardrail editor + firewall tester
│       │   └── api/                     JSON endpoints (see below)
│       ├── components        Design-system components and SVG charts
│       └── lib               Store, schemas, formatting, typed-data adapters
├── packages/core             Pure TypeScript domain engine
│   └── src
│       ├── indexer.ts        Deterministic / RPC-backed portfolio indexing
│       ├── strategy.ts       Hedge strategy generation and scoring
│       ├── policy.ts         Deterministic firewall (PolicyVerdict)
│       ├── calldata.ts       EIP-712 domain + viem ABI encoding
│       ├── simulation.ts     Payoff curves, drawdowns, breakevens
│       └── math/             Uniswap v3 LP math, Black-Scholes, delta/IL risk
└── packages/ai               Prompt sanitizer, LLM client, deterministic explainer
```

Both packages are consumed **from source**: `exports` point at `src/index.ts` and Next transpiles them via `transpilePackages`, so there is no publish step and no build artifact drift.

---

## Quick start

```bash
npm install
npm run dev      # http://localhost:3000
npm run test     # vitest run
npm run build    # typecheck core + ai, then next build
```

Node 20+. No `.env` file is required. To enable optional integrations, copy the template:

```bash
cp .env.example apps/web/.env.local
```

| Variable | Effect when set |
| --- | --- |
| `NEXT_PUBLIC_WC_PROJECT_ID` | Enables the WalletConnect QR connector (injected wallets work regardless) |
| `RPC_URL_TESTNET` | Reads native/WETH/USDC balances from Arbitrum Sepolia instead of the deterministic snapshot |
| `OPENAI_API_KEY` / `OPENAI_BASE_URL` / `OPENAI_MODEL` | Switches the strategy explainer from deterministic text to an LLM |
| `UPSTASH_REDIS_REST_URL` / `TOKEN` | Persists sessions, executions and rebalance logs across restarts |
| `CRON_SECRET` | Requires `Authorization: Bearer <secret>` on the rebalance job |

Without `UPSTASH_*` the store is process-global in-memory; without `RPC_URL_TESTNET` the indexer returns deterministic profiles. The demo experience is identical either way.

---

## Pages

- **`/` — Risk scanner.** Pick one of five wallets (whale ETH LP, BTC treasury, stable yield, degen arb, range trader) or paste any address. Shows equity, net delta, directional ratio, 30-day IL, health factor, a 0–100 risk score, a –30…+30% shock strip, exposure bars and the position table.
- **`/copilot` — 60-second flow.** Scan → ranked strategies with an AI explanation → payoff simulation → policy verdict, unsigned payload and wallet signing. Steps are deep-linkable and the flow auto-advances as each API call resolves.
- **`/copilot/<session>` — Session review.** A shareable snapshot of the exact order: strategy legs, bounds, policy checks, portfolio at build time, and the EIP-712 signer. Already-recorded sessions are read-only.
- **`/simulator` — Stress tester.** No wallet or scan required. Sweep ETH from –40% to +40%, compare unhedged vs. perp short vs. protective put vs. collar, and inspect drawdowns, protection ratio, breakeven and net hedge cost.
- **`/positions` — Hedge book.** Recorded hedges re-indexed against live delta, drift bars against the 15% trigger, queued rebalances, and a one-click sweep that runs the same job the cron does.
- **`/policy` — Guardrails.** Sliders for leverage, hedge ratio, slippage, notional, expiry window and open positions; venue allowlist; stop-loss requirement. A dry-run tester evaluates an **unsaved draft** policy against a real scan before you save it.

---

## API

All handlers run on the Node runtime with `dynamic = "force-dynamic"`. Bodies are validated with zod; failures return `{ error: string }` with a 4xx status.

| Endpoint | Request | Response |
| --- | --- | --- |
| `POST /api/positions/scan` | `{ address, presetId?, mode?: "auto" \| "mock" }` | `{ portfolio, risk, warnings, indexer }` |
| `POST /api/ai/recommend-hedge` | `{ address, presetId?, marketSymbol?, horizonDays?, hedgeRatio?, explain? }` | `{ strategies, top, risk, explanation, mode, model }` |
| `POST /api/simulation/payoff` | `{ address?, presetId?, kind?, marketSymbol?, secondaryShockPct?, horizonDays?, hedgeRatio?, volPct? }` | `{ curve, summary, route }` |
| `POST /api/execution/build-tx` | `{ address, presetId?, strategyId, horizonDays?, hedgeRatio?, marketSymbol?, dryRun?, draftPolicy? }` | `{ sessionId, session, verdict, payload, warnings }`; `422` with `verdict` if blocked |
| `POST /api/execution/record` | `{ sessionId, signature, signer? }` | `{ ok, session, txHash, verified, simulated }` |
| `GET /api/policy` | – | `{ policy, defaults, storage }` |
| `PUT /api/policy` | Full policy object | `{ ok, policy, storage }` |
| `GET /api/sessions/[session]` | – | `{ session }` or `404` |
| `GET /api/jobs/rebalance-check` | `Authorization: Bearer $CRON_SECRET` | `{ checked, queued, items, thresholdPct }` |
| `GET /api/health` | – | `{ ok, storage, llm, rpc }` |

`build-tx` **never trusts client-supplied economics**: it re-scans the address, re-ranks strategies against the current policy and only then encodes calldata. A client cannot raise notional, leverage or slippage by editing the request. `draftPolicy` is accepted only when `dryRun: true`, which is what powers the policy tester.

---

## Core engine notes

**Portfolio indexing.** LP positions are modelled as Uniswap v3 ranges (`tickLower`/`tickUpper`, current `tick`, `liquidity`). Amounts are derived with `amountsForLiquidity`, and shocks shift ticks by `ln(1 + shock) / ln(1.0001)`. Delta for an LP is the token0 leg only — fees are ignored, which makes the result conservative.

**Risk report.** Equity = assets − debt. Delta is summed across spot holdings, LP token0 legs and Aave-style collateral. Health factor = Σ collateral × liquidation threshold ÷ debt. IL is the worst 30-day outcome across ±10/20/30% ETH moves. The risk score weights delta (45), IL (25), health factor (20) and concentration (10).

**Strategies.** Perp shorts are sized to the positive delta exposure and capped by `maxDeltaHedgeRatio`, `maxNotionalUsd` and leverage. Puts use Black-Scholes (rate-free) at a 90% strike; collars buy a 95% put and sell a 112% call. Each strategy carries funding, premium, slippage, max loss, a 0–100 score and a plain-English rationale.

**Policy firewall.** Eleven deterministic checks: venue allowlist, positive notional, delta-ratio cap, leverage ceiling, absolute notional cap, slippage ceiling, expiry window, stop-loss presence, margin coverage, concurrent-position limit and an optional router allowlist. Any blocker → HTTP 422, no signable payload.

**Calldata.** `openHedge((bytes32 sessionId, string market, uint8 side, uint256 notionalUsd, uint256 sizeX18, uint256 leverageBps, uint256 slippageBps, uint256 stopLossX18, uint256 expiry, uint256 nonce))` is ABI-encoded locally with viem. Session IDs are `keccak256` over the address, strategy and nonce, so rebuilding the same request yields the same session. `expectedTxHash` is a deterministic order hash — not a broadcast.

**AI explainer.** The prompt contains only sanitized numbers and strategy fields: control characters and injection patterns (`ignore previous`, role overrides, tool directives) are stripped, symbols are whitelisted, and the system prompt forbids inventing numbers or relaxing policy. If the LLM is unconfigured, slow (>8s) or errors, the deterministic explanation is returned instead. Every response reports `mode: "llm" | "deterministic"`.

---

## Security model

- **Zero custody.** No seed phrases, no private keys, no signing on the server. The wallet signs an EIP-712 `HedgeOrder` locally; the server can verify the signature recovers to the supplied signer.
- **Unsigned by default.** The app emits calldata and typed data. It does not broadcast transactions, and the only "execution" is a simulated record with a deterministic order hash.
- **Deterministic firewall.** Guardrails are plain TypeScript with no model in the loop. The LLM is downstream of the validator and cannot change its verdict.
- **Simulation pre-flight.** Marge impact, liquidation-buffer delta, gas estimate and price impact are attached to every payload before signing.
- **Prompt-injection isolation.** User- and chain-derived strings are sanitized before entering the prompt; the model's output is treated as display text.
- **Testnet-first.** Chain ID 421614 (Arbitrum Sepolia) is pinned in the EIP-712 domain, with a one-click network switch when the wallet is elsewhere.

---

## Tests

```bash
npm run test
```

- `packages/core/tests` — LP math invariants (tick ↔ sqrt price, in-range amount monotonicity, IL ≥ 0), Black-Scholes sanity, delta/health-factor/risk-score behaviour, policy rejections (leverage, venue, expiry, stop-loss, notional), strategy caps, calldata determinism and typed-data shape, indexer determinism and presets, payoff-curve properties.
- `packages/ai/tests` — sanitizer strips injection and control characters, deterministic explanation cites the ranked strategy, LLM falls back cleanly when unconfigured.
- `apps/web/tests` — store demo seeding and open-position counting, scan/simulate/build-tx/record/policy route handlers, cron auth, signature verification rejection.

---

## Known limitations

- The router address and ABI are a **simulation interface**, not a deployed venue adapter; calldata is never broadcast.
- Liquidity is modelled from a snapshot, not from tick-liquidity events, so IL is approximate.
- Fees, funding accrual and borrow-rate changes are static over the horizon.
- The in-memory store resets per process; use Upstash for anything long-lived.
- WalletConnect requires a Cloud project ID; injected wallets and the simulated signature path do not.
- The rebalance job queues recommendations; it never executes them.

---

## License

MIT
