# DECISIONS — Guardrail

Format: `## D<n> · <title>` — context, decision, consequence.

## D1 · Single contract with `policy` and `subscription` modules
**Context:** Subscriptions must be bounded by the same rules as one-off spends. Two contracts would need cross-contract auth and an extra deploy step.
**Decision:** One Soroban crate `guardrail` with modules `policy.rs`, `subscription.rs`, shared `storage.rs`/`errors.rs`/`events.rs`.
**Consequence:** One contract ID for the app and indexer; subscription charges directly reuse policy validation. Modular code keeps the separation clean.

## D2 · Allowance-vault model
**Context:** Pulling from the subject's own wallet via `transfer_from` requires the subject to pre-approve the contract and makes "remaining allowance" a derived value.
**Decision:** Owners (or anyone) `fund_policy` into a per-policy vault held by the contract. `spend` moves funds vault → merchant after policy checks. `revoke` refunds the remainder to the owner.
**Consequence:** Remaining allowance is explicit on-chain state; no approval dance; the parent's exposure is capped at what they funded. Documented clearly in README.

## D3 · Demo token is a custom SAC (`USDC:<our issuer>`)
**Context:** Circle's testnet USDC is rate-limited and not mintable by us.
**Decision:** Deploy a classic asset `USDC` with a Guardrail-controlled testnet issuer. It is a real Stellar Asset Contract with the standard SAC interface. Clearly labeled "demo USDC (dUSDC), testnet only" in UI/docs.
**Consequence:** Faucet can mint arbitrary amounts for Judge Mode; contract code is identical to production.

## D4 · Embedded ed25519 signer in the browser (pre-approved fallback)
**Context:** Passkey smart accounts (OZ Smart Account Kit + WebAuthn secp256r1 verifier) are the target 2026 primitive but carry integration risk without a browser to test WebAuthn ceremonies.
**Decision:** v1.0 ships an embedded ed25519 signer (keys generated in the browser, stored in localStorage, testnet-only). Clearly labeled in UI. WebAuthn passkey accounts go on the roadmap.
**Consequence:** Zero-install judge experience; real on-chain auth with three distinct signers (owner/subject/merchant). Revisit passkeys only after v1.0 is complete.

## D5 · Frontend works standalone against RPC; backend is additive
**Context:** Judges may click a static hosted link. A required backend is a single point of failure.
**Decision:** The React app talks directly to Soroban RPC for all reads and writes. `server/` adds an indexer, REST API, faucet and fee-bump relayer and is used when `VITE_API_URL` is configured.
**Consequence:** Hosted static demo is fully functional. Backend remains a real, tested artifact demonstrating indexing and sponsorship.
