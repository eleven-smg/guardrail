# SUBMISSION — Stellar Hacks: Full Orbit · Guardrail

> Track: **Guardrail — programmable spending rules for smart accounts** on Stellar Testnet.
> Status: contracts deployed, tested, and verified on Stellar Testnet; documentation finalized 2026-12-29. Hosted live URL and recorded demo video are still to be published (see Links).

## Links

- Public repository: <https://github.com/eleven-smg/guardrail> — branch `orbit/guardrail-v1` pushed to `origin`; public visibility and default-branch merge were not verified from this workspace.
- Live app: **not published yet** (tracked as P6-T4). The app runs locally with `npm install` then `npm run dev`; see README Quick start.
- Demo video: **not recorded yet**. Shot-by-shot script and recording checklist: [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md).
- Feature guide: [`docs/FEATURE-GUIDE.md`](docs/FEATURE-GUIDE.md); offline guided tour: [`docs/tour/onboarding.html`](docs/tour/onboarding.html).
- Release notes: [`CHANGELOG.md`](CHANGELOG.md).

## Deployed contracts (Stellar Testnet)

Every contract ID below has a matching deploy transaction and was verified live against Stellar Testnet.

| Contract | ID | Deploy tx | Details |
|---|---|---|---|
| Guardrail (policy engine) | `CBXDUQIFG7MUQ3B7ZKI7WEHHYKNAH7DPE5XDOMHJIAS5SV4W5N5LPIBL` | `983f456b47a4b9eb2644d6f03b52d3fcd9acee93cd015c9c251ea7d483e5eed3` | `version()` = `guardrail-1.0.0`; wasm 27,596 bytes, sha256 `99ca93a3d1add907756abf9dcc24f96b46c4dc4d7e947b8549289c7ec90fdff2` (matches on-chain bytecode); deployed 2026-12-27T03:29:15Z |
| Test USDC (TUSD) | `CBHJCT32QTBFTCW7MMUV4UYRHFYYWCFRVTXPGR3FFY6X2W3SGFMJOGYQ` | `7fa73471b06d20e91319ec76a67d798614477024160ccfc04ce4feb495a7f158` | Test token, 7 decimals, open faucet, 60 s per-address cooldown |

- Network: Stellar Testnet (`Test SDF Network ; September 2015`)
- RPC: `https://soroban-testnet.stellar.org`
- Explorer: `https://stellar.expert/explorer/testnet`
- Admin / deployer: `GBRRRRJBHQLX57QEIZQRRPEXBWM6UJC5BN4UH3WOVT3SLY7V6EQ7LR7Z`
- Machine-readable metadata: [`deployments/testnet.json`](deployments/testnet.json), [`app/src/deployments.json`](app/src/deployments.json)

## What was built

Guardrail enforces spending rules on-chain. An owner grants a subject — a child, a teammate, or an AI agent — a **policy**: a per-purchase cap, a weekly/monthly budget, a merchant allowlist, and an expiry. The allowance sits in a per-policy vault held by the Soroban contract, and every payment (a one-off `spend` or a recurring subscription `charge`) runs the same rule check and reverts with a typed error code if any limit is broken. Owners can pause, resume, edit, top up, withdraw, or instantly revoke-and-refund a policy. Deployed to Stellar Testnet; Judge Mode seeds a parent, a teen, an AI agent, and a merchant so every rule path is clickable.

### Deliverables

- **Soroban contract** (`contracts/guardrail`): policy module, subscription module, per-policy vault, 24 typed error codes, events, TTL bumps, admin emergency pause that never blocks withdrawals/refunds. 47 host tests.
- **Test token** (`contracts/dusdc`): SEP-41 style Test USDC with open faucet.
- **TypeScript SDK** (`sdk/`): typed client for every contract call and view, error decoding with Guardrail/TUSD namespace separation, TUSD token client. 115 tests.
- **Fastify backend** (`server/`): REST routes for stats, policies, plans, subscriptions, decoded contract events; faucet transaction preparation with 60 s rate limiting; signature-preserving fee-bump relayer. 27 tests.
- **Web app** (`app/`): Vite + React + Tailwind, zero-install Judge Mode with four embedded testnet signers, owner dashboard (create/edit/top up/withdraw/pause/resume/revoke), subject allowance view, merchant checkout with contract simulation checks, subscriptions with plan publishing/charging/pause/resume/cancel, activity log with tx links and blocked-attempt error codes, About/contracts page with reset.
- **Scripts**: `scripts/smoke.mjs` (on-chain smoke), `scripts/e2e-demo.mjs` (9-beat end-to-end testnet run).
- **CI workflow**: `.github/workflows/ci.yml` with 4 jobs (contracts, sdk, server, app). First GitHub Actions run not yet verified.
- **Docs**: README, this submission, feature guide, guided tour, demo script, changelog.

## Proof / verification evidence

All evidence was produced on Stellar Testnet; rejected actions are simulation-only reverts (no ledger state change, no tx hash) with the contract's typed error code.

### End-to-end demo (`npm run e2e`)

Last run 2026-12-29T15:58:13Z: **9/9 beats passed**, **17 confirmed transactions**, **7 rejected simulations**; result in [`deployments/e2e-result.json`](deployments/e2e-result.json).

| Beat | Result | Evidence |
|---|---|---|
| 1. Create 3 policies + fund 3 vaults | Passed | 7 txs (faucet + 3 creates + 3 funds), policies #19/#20/#21 |
| 2. Allowed purchase | Passed | tx `5abdd8879c34303c8f0ce25a3e22b40d6c547b321dbd367bce7ced0f25901486` |
| 3. Over-per-tx cap | Rejected as expected | `OverPerTxCap (#11)` |
| 4. Non-allowlisted merchant | Rejected as expected | `MerchantNotAllowed (#13)` |
| 5. Pause policy, reject spend, resume | Passed | pause tx `8f416d932b5d2dcf93215976e891061d3db87ee4362c9b4727b5d5b2d1bc3726`, resume tx `d7a273bc99d9adaf2c9182e50aacc99c2e74b4746586bbb86b65d2ef6ca73c0a`, reject `PolicyPaused (#8)` |
| 6. Publish plan, subscribe, charge, duplicate charge | Passed | plan tx `8d0fb9d696534220fd08245d7b917aea1f6ec08de9147fc198025f8d71bfce78`, subscribe tx `55875e2d6a14ff0c346764c8a7a6dc21ca2581a56b2b9c2f82fdfb8199a01c99`, charge tx `d8e52f1c24deda0832d5588156a4fdab06adda03f7930d2bb805b8459358ebbd`, duplicate reject `NotDue (#19)` |
| 7. Subscription pause/resume/cancel | Passed | pause tx `a256cf62119390306471280dd7988d686b6cb590548b0173b19249575c5aefbb`, resume `bfc2636e5fa4e43cd15c4866fc42474eea257b30a093e380bd12f9ac335172ee`, cancel `777cdd87e7716f07f33960738ca982410167c0c75cf6fa7de6df4c5847f5dc8e`; rejects `SubscriptionPaused (#18)`, `SubscriptionInactive (#17)` |
| 8. Revoke policy (refund) + reject spend | Passed | revoke tx `5c04503aa10c5b335664064f59a3e1d51f55d0fdb243c3c25b44dc769878640f`, reject `PolicyRevoked (#9)` |
| 9. Activity/state summary | Passed | stats policies 21, plans 14, subscriptions 14, volume 25 TUSD; weekly policy #19 remaining 11 TUSD |

Full tx map: [`deployments/e2e-result.json`](deployments/e2e-result.json) (`txs`, `rejections`, `state`).

### On-chain smoke (`npm run smoke`)

Last run 2026-12-29T00:59:02Z: 9 confirmed txs + 4 simulation rejections (`OverPerTxCap #11`, `MerchantNotAllowed #13`, `ContractPaused #23`, `NotDue #19`); result in [`deployments/smoke-result.json`](deployments/smoke-result.json). Selected txs: create policy `336ae6a60a39cbabaaf712a69f5708e926343242a60946e5fadf358ded003b96`, fund `ff9c90d8be0e467e0234fcc443eb9aad261b3c2302b04fc9e197dc7618188d43`, spend `22176fd24a4a12e1cd3b61960ac869bd9efce093d4cff30caab20216135c32ff`, charge `c1f9edeffe968e1d0ea30df3cf7bfdf46539eeb939fb49d64c909c25b2e710ff`.

### Automated tests

- Contract: 47/47 host tests pass (recorded 2026-12-29; `cargo test -p guardrail --target x86_64-pc-windows-gnu --lib`).
- SDK: 115/115 vitest tests pass (3 files), re-run 2026-12-29.
- Server: 27/27 vitest tests pass (2 files), re-run 2026-12-29.
- Typecheck: clean across sdk/server/app, re-run 2026-12-29.
- App build: Vite production build passes (678 modules), re-run 2026-12-29.

### Browser walkthrough evidence

Recorded in `PROGRESS.md` (2026-12-29 14:34Z) against Stellar Testnet: pause/resume/edit/top-up/withdraw/revoke, allowance remaining from chain, allowed spend, over-cap and non-allowlisted rejects, subscription charge and NotDue reject, subscription pause/resume/cancel, plan publish + subscribe, Activity tx links to Stellar Expert.

## How judges can verify in five minutes

1. Clone the repo and run `npm install` then `npm run dev` (Node 22+).
2. Open the local URL and click **Launch Judge Mode** (creates four throwaway testnet accounts, funds them, creates three policies and two subscriptions).
3. On **Policies**, inspect the three seeded policies and click any action (pause/resume, edit, top up, withdraw, revoke).
4. Open **Allowance** and **Checkout**; pay an allowed amount at DemoShop, then trigger **Over the per-purchase cap** and **Merchant not on allowlist** to see the contract reject during simulation with error codes `#11` and `#13`.
5. Open **Subscriptions**; charge the due subscription, then click **Charge now** again to see `NotDue #19`.
6. Open **Activity** to see confirmed tx hashes linking to Stellar Expert and rejected attempts with error codes; open **About & contracts** for contract IDs and the full error table.
7. Optionally run `npm test`, `npm run typecheck`, `npm run build`, and `npm run e2e` (network required for the last one).

## Known limitations / not yet done

- Hosted live URL not published; demo video not recorded. Repo is pushed to `orbit/guardrail-v1` on `eleven-smg/guardrail`; public visibility/default branch not verified.
- Testnet only; TUSD is a demo token; embedded localStorage demo signer, not a hardware/passkey wallet; no mainnet audit.
- `npm run deploy` and `npm run verify` reference missing scripts (`scripts/deploy.mjs`, `scripts/verify.mjs`).
- Cold Judge Mode seed under 60 s with the pipelined seed is still pending re-verification (previous measured runs: 61 s and 90 s).
- CI workflow is written but its first GitHub Actions run/YAML validation is unverified.
- No in-app admin pause control, no UI to edit/deactivate plans, no mobile About nav link (use `#/about`).
- Backend is independently tested and not required by / wired into the web app.
