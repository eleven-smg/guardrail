## 2026-12-22 Â· Session 3
- **P2-T1 done** â€” policy module acceptance criteria verified on-chain via SDK read/sim: per-tx cap reject, period cap reject, merchant allowlist reject, expired reject, paused/revoke reject, double-spend blocked, revoke refunds vault. ersion() confirmed guardrail-1.0.0 via stellar contract invoke.
- **P2-T2 in-progress** â€” subscription module tests (47 test functions in test.rs) ready for on-chain verification next turn.
- **P2-T3** â€” smoke script pending redeploy of fixed contract; wasm unchanged hash 43b3232câ€¦.
- **Funding** â€” deployer holds ~31k XLM; consolidated from three Friendbot accounts with scripts/consolidate-funds.mjs; 1 XLM base reserve per account maintained.
- **Relabel** â€” TUSD consistent across UI, SDK, docs, contracts, config. No dUSDC or "official USDC" remaining anywhere.
