# BACKLOG — post-v1.0 only

Scope frozen after P0. Anything not in MAP.md §9 lands here.

## Contracts
- Passkey smart accounts: OZ Smart Account + WebAuthn (secp256r1) verifier so owner/subject auth is a passkey signature.
- ZK private payroll module: prove income ≥ threshold without revealing amount (Groth16/UltraHonk on BN254 via Soroban BN254 host functions).
- Auto top-up: recurring allowance funding via Standing Order-like pull.
- Multi-owner / guardian recovery and spending-limit escalation approvals (request → approve flow for over-cap spends).
- Per-category merchant tagging (KYC-lite merchant registry) and dynamic per-tx caps for agent bursts (rolling 24h velocity).
- Contract upgrade path (admin-gated `upgrade`) and migration.
- Mainnet readiness: security audit, formal invariants (Kani), USDC (Circle) + EURC.

## Agents & SDK
- MCP server exposing `guardrail.can_spend`, `guardrail.spend`, `guardrail.remaining` as tools for agent frameworks.
- x402 / Cards402 style HTTP 402 middleware built on `spend`.
- React Native / PWA push notifications for "allowance low" and "blocked attempt".
- Spending insights: category charts, anomaly detection on blocked attempts.

## Platform
- Production fee-bump sponsoring with per-IP budgets and rate limiting at the edge.
- Postgres persistence for indexer; webhooks for merchants.
- Fiat on-ramp and card issuing integration (non-goal for v1.0).
- Multi-language UI, accessibility audit.
- True passkey-gated key encryption (WebAuthn PRF) for local signer.
