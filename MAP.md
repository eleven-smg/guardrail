# Guardrail — North Star Map

> **Set the rules once. Money follows them — allowances, subscriptions, budgets, instant revoke.**

Stellar Hacks: Full Orbit · Guardrail track · build window Dec 14–29, 2026 · testnet only.

---

## 1. One-liner

Guardrail is a **consumer-grade policy engine for smart accounts on Stellar**: a Soroban contract plus a zero-install web app that lets a non-technical person give a child, a teammate, or an AI agent a *real* on-chain spending allowance — per-transaction caps, weekly/monthly budgets, merchant allowlists, expiry, and one-tap revoke — and lets merchants pull recurring subscriptions that are themselves bounded by the same rules.

## 2. The opportunity

2026 shipped delegated auth and smart accounts on Stellar. Setting a spending rule still means writing a contract. Meanwhile:

* **Parents** hand a teen a card and hope. No per-merchant caps, no instant kill switch, no visibility.
* **Small teams** reimburse receipts. They cannot give a contractor a $500/month tooling budget that only works at 3 vendors.
* **AI agents** now hold keys and spend. Nobody can say "this agent may spend $2 per call, only at these APIs, only until Friday."
* **Subscriptions** are the #1 source of unauthorized charges: the merchant holds the mandate, not the customer.

Existing Stellar tooling is developer-first (Standing Order Labs, Subfy, Cards402). There is no *judge-clickable, human-readable* policy layer. That is the gap Guardrail fills.

## 3. Users & jobs to be done

| User | Job | Guardrail answer |
|---|---|---|
| Parent ("owner") | Give a weekly allowance that cannot be overdrawn | Policy: $10/week, $10 per tx, only DemoShop, auto-expires in 30 days |
| Teen / team member ("subject") | Spend without asking, see what's left | Subject view: remaining this period, remaining per-tx, spend log |
| Merchant | Get paid on a schedule without card rails | Plan + pre-authorized subscription, charge is policy-checked on-chain |
| AI agent operator | Bound an autonomous spender | Same policy primitive, no UI needed — agent signs `spend` |
| Auditor / judge | Verify rules are real | Contract ID, tx hashes, on-chain events, failed tx for the over-cap attempt |

## 4. Why this wins

1. **Real enforcement, not a spreadsheet.** Every rule is enforced inside a Soroban contract. The over-limit purchase *fails on-chain* and we show the tx hash + error code.
2. **Consumer surface.** 30-second Judge Mode: one tap creates parent + kid + merchant + agent + a live subscription, then walks the story.
3. **Composable primitive.** The same `policy` is what a family, a DAO payroll clerk, or an agent framework calls. We ship a typed TS SDK so any agent can use it.
4. **Subscriptions bounded by policy.** A merchant cannot overcharge because `charge()` runs the policy check. That is a novel, demonstrable guarantee.
5. **Honest engineering.** Full Rust test suite, CI, documented limits, no fake tx hashes.

## 5. Architecture

```
┌──────────────────────────────────────────────────────────────────────────┐
│  Browser (Vite + React + Tailwind)  — self-custody, no install           │
│  • embedded ed25519 signer (localStorage, testnet only)                   │
│  • Soroban RPC reads/writes via @stellar/stellar-sdk                      │
│  • Judge Mode seeds demo actors + funds them from the demo faucet         │
└───────────────┬──────────────────────────────────┬───────────────────────┘
                │ simulate / sign / submit          │ optional REST reads
                ▼                                   ▼
┌──────────────────────────────┐      ┌────────────────────────────────────┐
│ Stellar Testnet              │      │  server/ (Fastify, TypeScript)     │
│ • Soroban RPC                │◀─────│  • event indexer (getEvents poll)  │
│ • Guardrail contract         │      │  • REST: policies/plans/subs/log   │
│ • Test USDC (TUSD) (SEP-41)  │      │  • faucet + fee-bump relayer       │
│ • Horizon (balances)         │      │  • /api/seed (server-side demo)    │
└──────────────────────────────┘      └────────────────────────────────────┘
```

The web app is fully functional against testnet RPC alone (this is what is hosted).
The server adds an indexer, an aggregated API, a faucet and a fee-bump relayer; the
app uses it when `VITE_API_URL` is set. Nothing in the demo depends on the server
being reachable — that is a deliberate reliability choice for judges.

## 6. Contract data model (`contracts/guardrail`)

```rust
Policy {
  id, owner, subject, token, label,
  per_tx_cap, period_cap, period_seconds,
  period_start, period_spent, total_spent, spend_count,
  allowlist: Vec<Address>, allow_all_merchants: bool,
  expires_at, paused, revoked, created_at, balance,
}
Plan { id, merchant, token, name, price, period_seconds, active, subscriber_count }
Subscription { id, plan_id, policy_id, subscriber, merchant, active, paused,
               last_charged_at, next_charge_at, charge_count, total_charged }
```

Storage keys: `Policy(u64)`, `OwnerPolicies(Address)`, `SubjectPolicies(Address)`,
`Plan(u64)`, `MerchantPlans(Address)`, `Sub(u64)`, `SubscriberSubs(Address)`,
`PlanSubs(u64)`, counters, `Admin`, `Volume`. All persistent entries are TTL-bumped
on touch (threshold 30d, extend 120d). Instance bumped on every entrypoint.

### Entrypoints

| Fn | Auth | Notes |
|---|---|---|
| `__constructor(admin)` | deploy | admin can `pause_all` in an emergency |
| `create_policy(owner, subject, token, label, per_tx_cap, period_cap, period_seconds, allow_all, allowlist, expires_at) -> u64` | owner | validation: caps > 0, period in [1h, 366d] |
| `update_policy(owner, id, ...)` | owner | cannot un-revoke; cannot raise caps past vault policy? no |
| `pause_policy / resume_policy / revoke_policy(owner, id)` | owner | revoke refunds vault balance to owner, terminal |
| `fund_policy(from, id, amount)` | from | anyone may top up (grandma) |
| `withdraw(owner, id, amount)` | owner | pulls unspent funds back |
| `spend(subject, id, merchant, amount)` | subject | **the enforcement path** |
| `can_spend(id, merchant, amount) -> bool` | none | view, mirrors spend checks |
| `policy_status(id) -> PolicyStatus` | none | remaining period/tx, next reset, reason code |
| `create_plan(merchant, token, name, price, period_seconds) -> u64` | merchant | |
| `update_plan(merchant, id, price, period_seconds, active)` | merchant | price change only affects future charges |
| `subscribe(subscriber, plan_id, policy_id) -> u64` | subscriber | policy must allow the merchant & token |
| `charge(merchant, sub_id) -> i128` | merchant | due check + policy check + transfer, atomic |
| `pause_subscription / resume_subscription / cancel_subscription(subscriber, id)` | subscriber | |
| views | — | `get_policy`, `list_policies(owner)`, `list_subject_policies`, `get_plan`, `list_plans`, `get_subscription`, `list_subscriptions`, `stats` |

### Enforcement order in `spend`

1. policy exists & not revoked → 2. not paused → 3. not expired → 4. amount > 0 →
5. amount ≤ per_tx_cap → 6. merchant allowed → 7. roll period if due →
8. period_spent + amount ≤ period_cap → 9. balance ≥ amount → 10. transfer →
11. persist + emit `spent`. Any failure reverts the whole tx with a typed error code.

## 7. Stellar primitives used

* **Soroban** contract with `#[contracttype]` storage, `contractevent` events, TTL bumps.
* **Stellar Asset Contract (SAC)** for Test USDC (TUSD) — real token transfers, not bookkeeping.
* **`require_auth` delegation**: owner (parent) authorizes rules; subject (kid/agent) authorizes spends; merchant authorizes charges. Three distinct signers, one contract.
* **Testnet RPC + Friendbot**, `stellar` CLI 30.x for deploy, `stellar contract invoke` for smoke tests.
* Roadmap (documented, not v1.0): OZ Smart Account + WebAuthn secp256r1 verifier for true passkey accounts, fee-bump sponsorship in production, ZK proof-of-income module.

## 8. Demo script (what the video shows, ≤3 min)

1. **0:00** Landing → "Try Judge Mode". One tap: creates parent, kid, merchant, agent accounts, funds them, deploys nothing (contract already live), seeds 3 policies + 1 plan + 1 subscription.
2. **0:20** Parent dashboard: policy cards ("Maya — $10/week, DemoShop only"), remaining bars, pause/revoke buttons.
3. **0:40** Kid view: "$10.00 left this week · $10.00 per purchase".
4. **0:55** Merchant checkout: charge **$7.50** → succeeds on-chain → tx hash link on stellar.expert, remaining drops to $2.50.
5. **1:20** Merchant checkout: charge **$12.00** → **rejected on-chain** (`OverPerTxCap`), tx hash shown as failed, UI explains the rule.
6. **1:45** Try at a non-allowlisted merchant → rejected (`MerchantNotAllowed`).
7. **2:00** Subscription: merchant charges the monthly plan → succeeds (policy-checked); attempt to raise price → rejected.
8. **2:20** Parent taps **Pause** → kid's next spend rejected instantly. Tap **Revoke** → funds refunded to parent, policy dead.
9. **2:40** Agent view: an API agent with a $2/call cap makes 3 calls, 4th rejected. Shows the SDK snippet.
10. **2:55** Contract IDs, test count, repo link.

## 9. Scope lock (v1.0)

IN: policy contract + subscription module + tests, TS SDK, Fastify indexer/API, React app with the 9 screens above, Judge Mode, testnet deploy, CI, docs, video script, live link.

OUT (see BACKLOG.md): fiat ramps, card issuing, mainnet, multichain, real passkey on-chain accounts (documented fallback), ZK payroll, auto top-ups, mobile native, MCP server (stretch only).

## 10. Risks & fallbacks

| Risk | Likelihood | Mitigation / fallback |
|---|---|---|
| Rust/wasm toolchain install fails on shared machine | med | retry with minimal profile; if blocked >45 min, keep tested source + deploy a minimal contract; never fake IDs |
| Friendbot rate limits during judge demo | med | server faucet + "bring your own funded account" path; pre-funded demo accounts committed as *public testnet* keys |
| Browser Buffer/polyfill issues with stellar-sdk | med | `buffer` polyfill + `global: globalThis` in Vite config; smoke test in `npm run build` |
| Passkey/Smart Account Kit integration | high | ed25519 embedded signer (documented, clearly labeled) — pre-approved fallback |
| Testnet RPC flakiness | med | retry with backoff, cache reads, show clear error states |
| GitHub auth for public repo | med | prepare repo + CI; push when token available; document exact push steps |
| Time | high | queue is strictly ordered; P0–P2 (contract) are non-negotiable, P3–P5 progressive |

## 11. Definition of Done (project)

* [x] Contract deployed to testnet, ID + deploy tx in README and SUBMISSION.md
* [x] `cargo test` green (≥25 tests), `pnpm test` green, `pnpm build` green
* [x] Judge Mode works from a cold browser in <60s (2027-01-01: 47.33 s / 48.97 s on live app)
* [x] Allowed spend, over-cap reject, merchant reject, pause, revoke, subscription charge all proven with tx hashes
* [x] README: architecture diagram, 5-minute walkthrough, run instructions, production readiness, roadmap
* [x] SUBMISSION.md with contract IDs, tx hashes, demo video link/script, team, track
* [x] CI workflow green on push
* [x] No secrets, no real funds, testnet only

## 12. Non-negotiables

1. Never fake a transaction, contract ID, or test result.
2. Never leave `main` broken.
3. Testnet only. Demo keys are public and labeled.
4. Every claim in the README must be reproducible with a command in it.
