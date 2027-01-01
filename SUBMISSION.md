# SUBMISSION — Stellar Hacks: Full Orbit · Guardrail

## Project name

**Guardrail**

## Tagline

**Set the rules once. Money follows them.** Programmable spending rules for smart accounts — enforced on-chain by Soroban at the moment of payment, not by an app that can be bypassed.

## Track

Stellar Hacks: Full Orbit — Stellar Testnet submission (Soroban smart contract + consumer app + SDK + optional backend).

## Description

Guardrail lets an owner — a parent, a team lead, or the operator of an AI agent — give someone a budget that cannot be exceeded, redirected, or overspent. The owner creates a **policy** on a Soroban contract: a per-transaction cap, a per-period budget (hour / day / week / month / year), a merchant allowlist (or "any merchant"), and an optional expiry. Funds sit in a **per-policy vault held by the contract**. The only ways money leaves are:

- `spend` — signed by the subject (the teen, teammate, or AI agent), for a one-off purchase; and
- `charge` — signed by a merchant on a subscription the subscriber pre-authorized.

Both paths call the **same on-chain validation and accounting code**, so a subscription can never bypass a rule a manual purchase has to respect. If any rule fails, the contract reverts with one of **24 stable, typed error codes** during Soroban simulation — before a transaction is signed, before any funds move. Owners can pause, resume, edit, top up, withdraw, or permanently revoke a policy; revoke refunds whatever is left in the vault. Subscriptions have a hard ceiling: the merchant charges the current plan price through the policy, so a price hike above the signed per-transaction cap is rejected with `OverPerTxCap (#11)`, and charges can happen at most once per period (`NotDue #19`).

Guardrail is aimed at three real audiences: **families** (a teen's weekly allowance restricted to approved shops), **teams** (per-purchase and monthly caps for shared spending), and **AI agents / smart accounts** (a hard per-call and per-period API budget that the owner can revoke in one transaction).

## How it works

1. **Owner creates a policy** (`create_policy`): subject, token, label, per-tx cap, period cap, period length, allowlist or allow-all, expiry. Caps must be positive with `per_tx_cap <= period_cap`; period must be 1 hour–366 days.
2. **Anyone funds the vault** (`fund_policy`): tokens move from the funder's wallet into the contract-held vault for that policy. Remaining allowance is explicit on-chain state — no `transfer_from` approval dance.
3. **Subject spends** (`spend`): the contract validates in a fixed order — contract paused → policy revoked → policy paused → expired → positive amount → per-tx cap → allowlist → period cap (auto-rolls over when the period ends) → vault balance — then transfers vault → merchant atomically and updates `period_spent`, `total_spent`, `spend_count`, and global volume.
4. **Merchant publishes a plan and charges** (`create_plan`, `subscribe`, `charge`): subscribing checks the plan is active, the policy is not revoked/paused, token matches, the subscriber is the policy owner or subject, the merchant is allowlisted, and the plan price fits within the policy's per-tx and period caps. `charge` checks merchant auth, subscription active/unpaused, plan active, and `now >= next_charge_at` (`NotDue` otherwise), then calls the same `apply_spend` with the current plan price.
5. **Owner controls**: `pause_policy` / `resume_policy` stop and restore spending instantly; `update_policy` changes rules; `withdraw` returns unspent funds; `revoke_policy` is terminal and refunds the remaining vault to the owner. Subscriber or policy owner can `pause_subscription`, `resume_subscription`, `cancel_subscription`.
6. **Admin kill-switch**: `set_paused` stops all spends and charges but never blocks withdrawals, revokes, or cancels.

In the app, **Judge Mode** generates four throwaway testnet identities in the browser (Ada/parent, Maya/teen, DemoShop/merchant, Scout/AI agent), funds them from Friendbot, mints TUSD from the token faucet (10,000 TUSD per call, 60 s cooldown per address), publishes three policies + two plans, funds $85 of policy vaults, and opts into two subscriptions, so every rule path is clickable without installing a wallet. The app also provides a **Get test USDC** faucet button for the active signer (10,000 TUSD, 60 s cooldown, records a `faucet` activity entry), merchant plan **Pause/Activate**, a Checkout verdict that resets when inputs change, human-readable contract/network error messages, and a mobile bottom-nav **About** item.

## What is on-chain

- **Policies**: owner, subject, token, label, per-tx cap, period cap, period length, allowlist / allow-all flag, expiry, paused/revoked flags, vault balance, period start/spent, total spent, spend count.
- **Vaults**: one per policy, held by the contract; funds move only through validated `spend`/`charge`, owner `withdraw`, or `revoke` refund.
- **Plans**: merchant, token, name, price, period, active flag, subscriber count.
- **Subscriptions**: plan, policy, subscriber, merchant, token, amount, active/paused flags, last/next charge time, charge count, total charged.
- **Global stats**: policy count, plan count, subscription count, cumulative settled volume, emergency-pause flag.
- **Events** for policy creation/update/state, funding, spend, withdrawal, revoke, plan/subscription lifecycle and charges.
- **24 typed error codes** (stable numbering, part of the public API).

## Deployed contracts (Stellar Testnet)

Network passphrase: `Test SDF Network ; September 2015` · RPC: `https://soroban-testnet.stellar.org` · Horizon: `https://horizon-testnet.stellar.org` · Explorer: https://stellar.expert/explorer/testnet

| Contract | Contract ID | Details | Deploy tx |
| --- | --- | --- | --- |
| Guardrail (policy + subscription engine) | [`CBXDUQIFG7MUQ3B7ZKI7WEHHYKNAH7DPE5XDOMHJIAS5SV4W5N5LPIBL`](https://stellar.expert/explorer/testnet/contract/CBXDUQIFG7MUQ3B7ZKI7WEHHYKNAH7DPE5XDOMHJIAS5SV4W5N5LPIBL) | wasm sha256 `99ca93a3d1add907756abf9dcc24f96b46c4dc4d7e947b8549289c7ec90fdff2`, 27,596 bytes, `version()` = `guardrail-1.0.0`, admin `GBRRRRJBHQLX57QEIZQRRPEXBWM6UJC5BN4UH3WOVT3SLY7V6EQ7LR7Z` | [`983f456b47a4b9eb2644d6f03b52d3fcd9acee93cd015c9c251ea7d483e5eed3`](https://stellar.expert/explorer/testnet/tx/983f456b47a4b9eb2644d6f03b52d3fcd9acee93cd015c9c251ea7d483e5eed3) |
| Test USDC (TUSD) | [`CBHJCT32QTBFTCW7MMUV4UYRHFYYWCFRVTXPGR3FFY6X2W3SGFMJOGYQ`](https://stellar.expert/explorer/testnet/contract/CBHJCT32QTBFTCW7MMUV4UYRHFYYWCFRVTXPGR3FFY6X2W3SGFMJOGYQ) | SEP-41 test token, 7 decimals, symbol `TUSD`, open faucet 10,000 TUSD per call with 60 s cooldown | [`7fa73471b06d20e91319ec76a67d798614477024160ccfc04ce4feb495a7f158`](https://stellar.expert/explorer/testnet/tx/7fa73471b06d20e91319ec76a67d798614477024160ccfc04ce4feb495a7f158) |

## Proof transactions (real testnet hashes)

**End-to-end run** (`node scripts/e2e-demo.mjs`, 2026-12-29T15:58:13Z, 9/9 beats, 17 confirmed txs + 7 rejected simulations; policies #19/#20/#21, plan #14, subscription #14; final stats: 21 policies, 14 plans, 14 subscriptions, 25 TUSD cumulative volume; full log `deployments/e2e-result.json`):

| Beat | Flow | Tx / result | Proves |
| --- | --- | --- | --- |
| 1 | Create weekly policy #19 | [`7d894715a575c4d10f4e92788676a2fc6a6401ce4b2c7148979bf5cb0e0eeb65`](https://stellar.expert/explorer/testnet/tx/7d894715a575c4d10f4e92788676a2fc6a6401ce4b2c7148979bf5cb0e0eeb65) | Policy created |
| 1 | Fund weekly vault (40 TUSD) | [`0e57a0e5b62c462d952ced1368ce7d7c87750ad20d154317561d0a0beb801faa`](https://stellar.expert/explorer/testnet/tx/0e57a0e5b62c462d952ced1368ce7d7c87750ad20d154317561d0a0beb801faa) | Vault funded |
| 2 | Allowed purchase (4 TUSD) | [`5abdd8879c34303c8f0ce25a3e22b40d6c547b321dbd367bce7ced0f25901486`](https://stellar.expert/explorer/testnet/tx/5abdd8879c34303c8f0ce25a3e22b40d6c547b321dbd367bce7ced0f25901486) | Rule-checked spend moves vault → merchant |
| 3 | Over per-tx cap | `OverPerTxCap (#11)` — rejected simulation | Cap enforced on-chain |
| 4 | Non-allowlisted merchant | `MerchantNotAllowed (#13)` — rejected simulation | Allowlist enforced on-chain |
| 5 | Pause / reject / resume policy #19 | [`8f416d932b5d2dcf93215976e891061d3db87ee4362c9b4727b5d5b2d1bc3726`](https://stellar.expert/explorer/testnet/tx/8f416d932b5d2dcf93215976e891061d3db87ee4362c9b4727b5d5b2d1bc3726) · `PolicyPaused (#8)` · [`d7a273bc99d9adaf2c9182e50aacc99c2e74b4746586bbb86b65d2ef6ca73c0a`](https://stellar.expert/explorer/testnet/tx/d7a273bc99d9adaf2c9182e50aacc99c2e74b4746586bbb86b65d2ef6ca73c0a) | Pause blocks spending; resume restores it |
| 6 | Publish plan, subscribe, charge, duplicate charge | [`8d0fb9d696534220fd08245d7b917aea1f6ec08de9147fc198025f8d71bfce78`](https://stellar.expert/explorer/testnet/tx/8d0fb9d696534220fd08245d7b917aea1f6ec08de9147fc198025f8d71bfce78) · [`55875e2d6a14ff0c346764c8a7a6dc21ca2581a56b2b9c2f82fdfb8199a01c99`](https://stellar.expert/explorer/testnet/tx/55875e2d6a14ff0c346764c8a7a6dc21ca2581a56b2b9c2f82fdfb8199a01c99) · [`d8e52f1c24deda0832d5588156a4fdab06adda03f7930d2bb805b8459358ebbd`](https://stellar.expert/explorer/testnet/tx/d8e52f1c24deda0832d5588156a4fdab06adda03f7930d2bb805b8459358ebbd) · `NotDue (#19)` | Recurring charge through policy rules; cadence enforced |
| 7 | Subscription pause / resume / cancel | [`a256cf62119390306471280dd7988d686b6cb590548b0173b19249575c5aefbb`](https://stellar.expert/explorer/testnet/tx/a256cf62119390306471280dd7988d686b6cb590548b0173b19249575c5aefbb) · [`bfc2636e5fa4e43cd15c4866fc42474eea257b30a093e380bd12f9ac335172ee`](https://stellar.expert/explorer/testnet/tx/bfc2636e5fa4e43cd15c4866fc42474eea257b30a093e380bd12f9ac335172ee) · [`777cdd87e7716f07f33960738ca982410167c0c75cf6fa7de6df4c5847f5dc8e`](https://stellar.expert/explorer/testnet/tx/777cdd87e7716f07f33960738ca982410167c0c75cf6fa7de6df4c5847f5dc8e); rejects `SubscriptionPaused (#18)`, `SubscriptionInactive (#17)` | Paused/cancelled subs cannot be charged |
| 8 | Revoke agent policy #21 + spend after | [`5c04503aa10c5b335664064f59a3e1d51f55d0fdb243c3c25b44dc769878640f`](https://stellar.expert/explorer/testnet/tx/5c04503aa10c5b335664064f59a3e1d51f55d0fdb243c3c25b44dc769878640f) · `PolicyRevoked (#9)` | Revoke refunds vault and is terminal |
| 9 | State summary | stats 21/14/14; weekly remaining 11 TUSD; books vault 25 TUSD; agent revoked, balance 0 | Cross-checks on-chain state |

Other beat-1 txs: faucet `19b9cbd8a668f310e1492178968e5af226979f5f5b52d1e6c73cdc4c749baa6c`; create book policy `641c718c6877929627f93fb125c7c821828312e18ae94034346c8468400f56c9`; create agent policy `f1dcbe8c41ea299ddda46a4833d91a0ee2ad7846e7dcd5fe91ed5e9e9eb12a4b`; fund book vault `99ddbeff24344c8f19353db6af1b9f1f4504ea7fab2f86951653622b1b3c0e20`; fund agent vault `a5dc86ca06696c22664983091fe8aeab522e8f7959778e187230d3af5a7da880`.

**On-chain smoke run** (`node scripts/smoke.mjs`, 2026-12-29T00:59:02Z, 9 confirmed txs + 4 rejected simulations; `deployments/smoke-result.json`):

- create_policy (#2): [`336ae6a60a39cbabaaf712a69f5708e926343242a60946e5fadf358ded003b96`](https://stellar.expert/explorer/testnet/tx/336ae6a60a39cbabaaf712a69f5708e926343242a60946e5fadf358ded003b96)
- fund_policy (10 TUSD): [`ff9c90d8be0e467e0234fcc443eb9aad261b3c2302b04fc9e197dc7618188d43`](https://stellar.expert/explorer/testnet/tx/ff9c90d8be0e467e0234fcc443eb9aad261b3c2302b04fc9e197dc7618188d43)
- spend_allowed (1 TUSD): [`22176fd24a4a12e1cd3b61960ac869bd9efce093d4cff30caab20216135c32ff`](https://stellar.expert/explorer/testnet/tx/22176fd24a4a12e1cd3b61960ac869bd9efce093d4cff30caab20216135c32ff)
- set_paused(true): [`1d14df39334fc815570f96ad620f4cd253d0255052c0d45d1338ab3d9235b43c`](https://stellar.expert/explorer/testnet/tx/1d14df39334fc815570f96ad620f4cd253d0255052c0d45d1338ab3d9235b43c)
- withdraw while paused (1 TUSD): [`91c84fcf16630a17301f98134c02acb71e8a519774e5f247f4b7076f0fc4cc24`](https://stellar.expert/explorer/testnet/tx/91c84fcf16630a17301f98134c02acb71e8a519774e5f247f4b7076f0fc4cc24)
- set_paused(false): [`daab5d4abec66fe41e62faed50112b3a6da8e860980dd8f20b880674b5d211a0`](https://stellar.expert/explorer/testnet/tx/daab5d4abec66fe41e62faed50112b3a6da8e860980dd8f20b880674b5d211a0)
- create_plan (#2, 0.5 TUSD/day): [`2a6c151ce533e5c9ea7750ac6a1599bb504b5aff9c637ec0f5c028b7681e01f9`](https://stellar.expert/explorer/testnet/tx/2a6c151ce533e5c9ea7750ac6a1599bb504b5aff9c637ec0f5c028b7681e01f9)
- subscribe (#2): [`e16fb4c7d41562fe21830f7fd7ebbe98884f858ede9fd80dd938c92acf2d07eb`](https://stellar.expert/explorer/testnet/tx/e16fb4c7d41562fe21830f7fd7ebbe98884f858ede9fd80dd938c92acf2d07eb)
- charge (0.5 TUSD): [`c1f9edeffe968e1d0ea30df3cf7bfdf46539eeb939fb49d64c909c25b2e710ff`](https://stellar.expert/explorer/testnet/tx/c1f9edeffe968e1d0ea30df3cf7bfdf46539eeb939fb49d64c909c25b2e710ff)
- Rejected simulations: `OverPerTxCap (#11)`, `MerchantNotAllowed (#13)`, `ContractPaused (#23)`, `NotDue (#19)`

**Browser-verified UI flows** (Chrome against live testnet, 2026-12-29): allowed 8 TUSD spend [`231383aa52410f06935cd5bdbce02138391416c9518009ffb93634ea8ce6c2fe`](https://stellar.expert/explorer/testnet/tx/231383aa52410f06935cd5bdbce02138391416c9518009ffb93634ea8ce6c2fe); DemoShop Pro 5 TUSD charge [`5b81a74fcc706ff1f7098f1449d0d303bec006c3ff3fa8175852b8ce93419e77`](https://stellar.expert/explorer/testnet/tx/5b81a74fcc706ff1f7098f1449d0d303bec006c3ff3fa8175852b8ce93419e77); second charge rejected `NotDue (#19)`; pause/resume/edit/top-up/withdraw/revoke and subscription pause/resume/cancel all confirmed (hashes in `README.md` and `PROGRESS.md`). Activity page showed 25 confirmed txs, 9 rejected simulations, 16.00 TUSD settled volume at that point.

## Links

- **Live app:** <https://glorybuilds.github.io/guardrail/> (verified HTTP 200, title "Guardrail - spending rules for smart accounts")
- **Repository:** <https://github.com/eleven-smg/guardrail> (branch `orbit/guardrail-v1`)
- **Demo video:** [`demo-video.mp4`](demo-video.mp4) (repo root; 104.6 s, 1920×1080, 11 narrated scenes; 11:51:48Z recorded 2026-12-31 on local dev build; **uploaded link in DoraHacks BUIDL 57891:** https://cdn.jsdelivr.net/gh/eleven-smg/guardrail@55d17a8/demo-video.mp4)
- **DoraHacks BUIDL:** https://dorahacks.io/buidl/57891 (id 57891, application 63648 under Stellar Hacks: Full Orbit, verified 2027-01-01)
- **Feature guide:** [`docs/FEATURE-GUIDE.md`](docs/FEATURE-GUIDE.md)
- **Guided tour:** [`docs/tour/onboarding.html`](docs/tour/onboarding.html) (single self-contained file, opens by double-click)
- **Demo script:** [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md)
- **Changelog:** [`CHANGELOG.md`](CHANGELOG.md)
- **Roadmap / evidence:** [`ROADMAP.md`](ROADMAP.md), [`PROGRESS.md`](PROGRESS.md)

## Tech stack

- **Contract:** Rust, Soroban SDK, `wasm32v1-none` release build (27,596 bytes), policy + subscription modules; custom SEP-41 test token `dusdc` (TUSD).
- **SDK:** TypeScript, `@stellar/stellar-sdk` 17.5, `GuardrailClient` / `TokenClient`, scval codec, error namespaces, amount helpers; 115 vitest tests.
- **App:** React 19, Vite 8, Tailwind CSS 4, static SPA on GitHub Pages, direct Soroban RPC, embedded ed25519 signer, localStorage session, hash routing.
- **Backend (optional, additive):** Fastify 5 + TypeScript — REST indexer routes, TUSD faucet preparation (60 s cooldown), signature-preserving fee-bump relayer; 27 vitest tests.
- **Scripts:** Node ESM — `smoke.mjs`, `e2e-demo.mjs`, `deploy.mjs` (dry-run by default; `--execute` requires `STELLAR_DEPLOY_OK=1`), `verify.mjs` (read-only judge verification; `--offline` supported).
- **CI:** GitHub Actions workflow with 4 jobs (contracts test + wasm build via Stellar CLI, sdk, server, app).

## Team

Built for Stellar Hacks: Full Orbit by the Guardrail team (GitHub `eleven-smg`).

## What was verified

| Check | Result |
| --- | --- |
| Contract host tests (`cargo test --workspace`) | **47/47 passed** (re-run 2026-12-31) |
| SDK tests (vitest) | **115/115 passed** (re-run 2026-12-31) |
| Server tests (vitest) | **27/27 passed** (re-run 2026-12-31; one combined run hit a 5 s `/api/health` timeout under parallel load, isolated re-run passed 27/27) |
| App typecheck + production build | clean across sdk/server/app; vite build **678 modules** (re-run 2026-12-31) |
| Deployed bytecode vs HEAD build | 27,596 bytes, sha256 `99ca93a3…` matches on-chain byte-for-byte; `version()` = `guardrail-1.0.0` |
| On-chain smoke (`npm run smoke`) | 9 confirmed txs + 4 rejected simulations (#11, #13, #23, #19) |
| End-to-end (`npm run e2e`) | 9/9 beats, 17 confirmed txs + 7 rejected simulations (#11, #13, #8, #19, #18, #17, #9) |
| `node scripts/verify.mjs --offline` | **PASS 7, FAIL 0, WARN 0, SKIP 6** (21.0 s, run 2026-12-31) |
| `node scripts/verify.mjs` live | **PASS 13, FAIL 0, WARN 0, SKIP 0** (31.0 s, run 2026-12-31): RPC healthy ledger 6538012, `version()` = `guardrail-1.0.0`, `stats()` policies 37 / plans 28 / subscriptions 24 / 25 TUSD volume, token decimals 7, 3/3 recorded e2e txs SUCCESS, wasm sha256 match, hosted app URL HTTP 200 |
| `node scripts/deploy.mjs --dry-run` | Passed (re-run 2026-12-31): wasm 27,596 bytes sha256 `99ca93a3…` matches recorded deployment; repo-local deployer `GBRRRRJB…`; no files changed |
| Fresh-clone verification (2027-01-01) | Fresh clone of commit `2c82ec4` in `%TEMP%\opencode\guardrail-cleanclone`: `npm install`, contract tests **47/47**, SDK tests **115/115**, server tests **27/27**, app typecheck and production build **678 modules** — all passed |
| Browser flows | Pause/resume/create/edit/top-up/withdraw/revoke; allowed spend; over-cap and non-allowlisted rejections; plan Pause/Activate; subscription charge / NotDue / pause / resume / cancel; plan publish + subscribe; Get test USDC faucet; Activity page; Judge Mode seed, idempotent resume and Reset demo (recorded in `PROGRESS.md`) |

## Production readiness

- **Testnet only.** TUSD is a test token with an open faucet (10,000 TUSD per call, 60 s per-address cooldown), not real USDC; contracts are unaudited — no real funds.
- **Embedded browser signer.** v1.0 generates ed25519 keys in the browser and stores them in `localStorage` (clearly labelled testnet-only). Freighter/Wallet Kit adapters and WebAuthn passkey smart accounts are roadmap items.
- **Judge Mode cold-seed time.** Landing copy says "about 50 seconds", matching measurement. Two consecutive cold-browser acceptance runs on the live GitHub Pages app on 2027-01-01 reached `seededAt` in **47.33 s** and **48.97 s** (dashboard 51.1 s / 52.05 s), both under the `<60 s` target (10 confirmed txs each, 11 activity entries, 0 page errors, idempotent reload, working Reset demo; `deployments/cold-seed-result.json`). The earlier 2026-12-29 run under parallel load measured 92.27 s and is kept as history. Reload/resume of an existing seed is fast (~0.7 s) and idempotent.
- **Not yet wired in UI:** editing a plan's name, price or billing period (`update_plan` exists on-chain/SDK; Pause/Activate toggles `active`), admin emergency pause (`set_paused` used by smoke script only), and changing a policy's spender (the edit-policy Spender dropdown is disabled because `update_policy` does not change the subject). The Landing `v1.0.0` link opens the GitHub repo, the Dashboard **Get test USDC** button mints 10,000 TUSD to the active signer (60 s cooldown) and records a `faucet` activity entry, and About is in the mobile bottom nav.
- **Session history is browser-local.** Rejected attempts are simulation-only (no tx hash, only the error code); confirmed/rejected counters reflect the current browser session, while volume and totals are read live from the contract.
- **Signer behaviour:** Subscribe always signs as the parent actor (valid as policy owner); "Charge now" is clickable when not due to demonstrate `NotDue (#19)`; Dashboard and subscription pause/resume/cancel actions always sign as parent.
- **Only DemoShop is a signable merchant**; BookNook, WeatherAPI and Corner Store are allowlist target addresses only.
- **CI workflow:** 4 jobs (contracts test + wasm build, sdk, server, app). GitHub Actions run [#52959824845](https://github.com/eleven-smg/guardrail/actions/runs/52959824845) on commit `85867ea` passed all jobs. Earlier runs `4d49d6c`, `a21821c`, `fc83d9c` passed sdk/server/app and failed only the contracts job at **Build release wasm** (soroban-sdk 30.1 requires Stellar CLI v30). The workflow fix installed Stellar CLI 30.1.0 and built via `npm run build:wasm` (`stellar contract build`).
- **DoraHacks submission:** Submitted and verified on 2027-01-01 — BUIDL **57891** (https://dorahacks.io/buidl/57891), application **63648** in Stellar Hacks: Full Orbit (hackathon 2507, Default Track 4848, status 4). Live description updated to 4 paragraphs with **The opportunity**, **What this addresses** and **Production readiness** sections and current test/build facts. Proof in `docs/submission/dorahacks-submission.json`, refreshed screenshot `docs/submission/dorahacks-buidl-57891.png`.
- **Server REST API** is tested independently and not consumed by the hosted app.
