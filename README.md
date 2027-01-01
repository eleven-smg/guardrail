# Guardrail

**Set the rules once. Money follows them.** Programmable spending rules for smart accounts on Stellar — enforced on-chain by a Soroban contract at the moment of payment, not by an app that can be bypassed.

Guardrail lets an owner (a parent, a team lead, or the operator of an AI agent) give a subject (a teen, a teammate, or an autonomous agent) an on-chain **policy**: a per-purchase cap, a per-period budget, a merchant allowlist (or "any merchant"), and an optional expiry. Funds sit in a **per-policy vault held by the contract**. Owners can pause, resume, edit, top up, withdraw, or permanently revoke-and-refund a policy. Every one-off payment (`spend`) and every recurring subscription charge (`charge`) runs the **same on-chain validation and accounting code** and reverts with one of **24 stable, typed error codes** during simulation — before anything is signed or any funds move.

Deployed and tested on **Stellar Testnet** only. The demo token is **Test USDC (TUSD)**, a purpose-built testnet token, not real USDC.

## Links

- **Live app (Stellar Testnet):** <https://glorybuilds.github.io/guardrail/> (verified HTTP 200, title "Guardrail - spending rules for smart accounts")
- **Repository:** <https://github.com/eleven-smg/guardrail> (branch `orbit/guardrail-v1`)
- **Demo video:** [`demo-video.mp4`](demo-video.mp4) (repo root; 104.6 s, 1920×1080, 11 narrated scenes; uploaded link in DoraHacks BUIDL 57891: https://cdn.jsdelivr.net/gh/eleven-smg/guardrail@55d17a8/demo-video.mp4)
- **DoraHacks BUIDL:** https://dorahacks.io/buidl/57891 — submitted to Stellar Hacks: Full Orbit (hackathon 2507, application 63648, status 4, verified 2027-01-01)
- **Hackathon submission:** [`SUBMISSION.md`](SUBMISSION.md)
- **Feature guide:** [`docs/FEATURE-GUIDE.md`](docs/FEATURE-GUIDE.md)
- **Guided tour (self-contained, opens by double-click):** [`docs/tour/onboarding.html`](docs/tour/onboarding.html)
- **Demo video script:** [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md)
- **Changelog:** [`CHANGELOG.md`](CHANGELOG.md)
- **Roadmap, progress, decisions:** [`ROADMAP.md`](ROADMAP.md), [`PROGRESS.md`](PROGRESS.md), [`DECISIONS.md`](DECISIONS.md), [`MAP.md`](MAP.md), [`BACKLOG.md`](BACKLOG.md)

---

## Deployed contracts (Stellar Testnet)

Network passphrase: `Test SDF Network ; September 2015` · Soroban RPC: `https://soroban-testnet.stellar.org` · Horizon: `https://horizon-testnet.stellar.org` · Explorer: <https://stellar.expert/explorer/testnet>

| Contract | Contract ID | Deploy tx | Details |
| --- | --- | --- | --- |
| Guardrail (policy + subscription engine) | [`CBXDUQIFG7MUQ3B7ZKI7WEHHYKNAH7DPE5XDOMHJIAS5SV4W5N5LPIBL`](https://stellar.expert/explorer/testnet/contract/CBXDUQIFG7MUQ3B7ZKI7WEHHYKNAH7DPE5XDOMHJIAS5SV4W5N5LPIBL) | [`983f456b47a4b9eb2644d6f03b52d3fcd9acee93cd015c9c251ea7d483e5eed3`](https://stellar.expert/explorer/testnet/tx/983f456b47a4b9eb2644d6f03b52d3fcd9acee93cd015c9c251ea7d483e5eed3) | `version()` = `guardrail-1.0.0`; wasm 27,596 bytes, sha256 `99ca93a3d1add907756abf9dcc24f96b46c4dc4d7e947b8549289c7ec90fdff2` (matches on-chain bytecode); deployed 2026-12-27T03:29:15Z; admin/deployer `GBRRRRJBHQLX57QEIZQRRPEXBWM6UJC5BN4UH3WOVT3SLY7V6EQ7LR7Z` |
| Test USDC (TUSD) | [`CBHJCT32QTBFTCW7MMUV4UYRHFYYWCFRVTXPGR3FFY6X2W3SGFMJOGYQ`](https://stellar.expert/explorer/testnet/contract/CBHJCT32QTBFTCW7MMUV4UYRHFYYWCFRVTXPGR3FFY6X2W3SGFMJOGYQ) | [`7fa73471b06d20e91319ec76a67d798614477024160ccfc04ce4feb495a7f158`](https://stellar.expert/explorer/testnet/tx/7fa73471b06d20e91319ec76a67d798614477024160ccfc04ce4feb495a7f158) | SEP-41-style test token, 7 decimals, symbol `TUSD`, open faucet (`faucet(to)` mints 10,000 TUSD, 60 s per-address cooldown) |

Machine-readable deployments: [`deployments/testnet.json`](deployments/testnet.json) and [`app/src/deployments.json`](app/src/deployments.json).

---

## Architecture

```text
Browser (React 19 + Vite 8 + Tailwind 4, static SPA on GitHub Pages)
  - embedded ed25519 signer (4 throwaway testnet keys in localStorage)
  - direct Soroban RPC reads / writes via @stellar/stellar-sdk (no backend in the path)
  - Judge Mode seeds parent + teen + merchant + AI agent + 3 policies
    + 2 plans + 2 subscriptions, then funds $85 of vaults
        |
        | simulate -> sign -> submit
        v
Stellar Testnet
  - Soroban RPC + Horizon + Friendbot
  - Guardrail contract: policy module + subscription module + per-policy vaults
  - Test USDC (TUSD) token contract (SEP-41 + faucet)
        ^
        | optional, tested independently; NOT called by the hosted app
server/ (Fastify 5 + TypeScript)
  - GET /api/health, /api/stats, /api/policies, /api/plans,
    /api/subscriptions, /api/activity (decoded contract events)
  - POST /api/faucet  (prepared TUSD faucet tx XDR, 60 s per-address cooldown)
  - POST /api/relay   (fee-bump submission preserving inner signatures)
```

The app talks directly to Soroban RPC for every read and write. The Fastify server is an additive, independently tested artifact; the app does not call it (`config.apiUrl` / `VITE_API_URL` is loaded but unused).

### Repository layout

- `contracts/guardrail/` — Soroban policy + subscription contract (`policy.rs`, `subscription.rs`, `errors.rs`, `storage.rs`), typed events, 47 host tests
- `contracts/dusdc/` — Test USDC (TUSD) SEP-41 token with faucet
- `sdk/` — TypeScript SDK (`@guardrail/sdk`): typed client for every call and view, error decoding, TUSD client, 115 tests
- `server/` — Fastify REST API, event decoder, faucet, fee-bump relayer (`@guardrail/server`), 27 tests
- `app/` — Vite + React + Tailwind demo UI (`@guardrail/app`)
- `scripts/` — `smoke.mjs`, `e2e-demo.mjs`, `deploy.mjs`, `verify.mjs`, `env.ps1`
- `deployments/` — testnet metadata and recorded results (`testnet.json`, `smoke-result.json`, `e2e-result.json`)
- `docs/` — feature guide and offline guided tour (`docs/tour/onboarding.html`)
- `.github/workflows/` — `ci.yml` (4 jobs), `contracts.yml`

---

## Proof on Stellar Testnet

All accepted actions below are real testnet transactions; rejected actions are **simulation-only reverts** (no ledger state change, no tx hash) carrying the contract's typed error code. New interactive runs produce new hashes.

### End-to-end demo — `npm run e2e`

Last recorded run 2026-12-29T15:58:13Z: **9/9 beats passed, 17 confirmed transactions, 7 rejected simulations**. Result: [`deployments/e2e-result.json`](deployments/e2e-result.json) (policies #19/#20/#21, plan #14, subscription #14; final stats: 21 policies, 14 plans, 14 subscriptions, 25 TUSD cumulative volume).

| Beat | Flow | Tx hash / result | Proves |
| --- | --- | --- | --- |
| 1 | Create weekly policy #19 | [`7d894715a575c4d10f4e92788676a2fc6a6401ce4b2c7148979bf5cb0e0eeb65`](https://stellar.expert/explorer/testnet/tx/7d894715a575c4d10f4e92788676a2fc6a6401ce4b2c7148979bf5cb0e0eeb65) | Policy created |
| 1 | Fund weekly vault (40 TUSD) | [`0e57a0e5b62c462d952ced1368ce7d7c87750ad20d154317561d0a0beb801faa`](https://stellar.expert/explorer/testnet/tx/0e57a0e5b62c462d952ced1368ce7d7c87750ad20d154317561d0a0beb801faa) | Vault funded |
| 2 | Allowed purchase (4 TUSD) | [`5abdd8879c34303c8f0ce25a3e22b40d6c547b321dbd367bce7ced0f25901486`](https://stellar.expert/explorer/testnet/tx/5abdd8879c34303c8f0ce25a3e22b40d6c547b321dbd367bce7ced0f25901486) | Rule-checked spend moves vault → merchant |
| 3 | Over per-tx cap | `OverPerTxCap (#11)` — rejected simulation | Cap enforced on-chain |
| 4 | Non-allowlisted merchant | `MerchantNotAllowed (#13)` — rejected simulation | Allowlist enforced on-chain |
| 5 | Pause / reject / resume policy #19 | pause [`8f416d932b5d2dcf93215976e891061d3db87ee4362c9b4727b5d5b2d1bc3726`](https://stellar.expert/explorer/testnet/tx/8f416d932b5d2dcf93215976e891061d3db87ee4362c9b4727b5d5b2d1bc3726) · `PolicyPaused (#8)` · resume [`d7a273bc99d9adaf2c9182e50aacc99c2e74b4746586bbb86b65d2ef6ca73c0a`](https://stellar.expert/explorer/testnet/tx/d7a273bc99d9adaf2c9182e50aacc99c2e74b4746586bbb86b65d2ef6ca73c0a) | Pause blocks spending; resume restores it |
| 6 | Plan, subscribe, charge, duplicate charge | plan [`8d0fb9d696534220fd08245d7b917aea1f6ec08de9147fc198025f8d71bfce78`](https://stellar.expert/explorer/testnet/tx/8d0fb9d696534220fd08245d7b917aea1f6ec08de9147fc198025f8d71bfce78) · subscribe [`55875e2d6a14ff0c346764c8a7a6dc21ca2581a56b2b9c2f82fdfb8199a01c99`](https://stellar.expert/explorer/testnet/tx/55875e2d6a14ff0c346764c8a7a6dc21ca2581a56b2b9c2f82fdfb8199a01c99) · charge [`d8e52f1c24deda0832d5588156a4fdab06adda03f7930d2bb805b8459358ebbd`](https://stellar.expert/explorer/testnet/tx/d8e52f1c24deda0832d5588156a4fdab06adda03f7930d2bb805b8459358ebbd) · `NotDue (#19)` | Recurring charge obeys policy rules; cadence enforced |
| 7 | Subscription pause / resume / cancel | [`a256cf62119390306471280dd7988d686b6cb590548b0173b19249575c5aefbb`](https://stellar.expert/explorer/testnet/tx/a256cf62119390306471280dd7988d686b6cb590548b0173b19249575c5aefbb) · [`bfc2636e5fa4e43cd15c4866fc42474eea257b30a093e380bd12f9ac335172ee`](https://stellar.expert/explorer/testnet/tx/bfc2636e5fa4e43cd15c4866fc42474eea257b30a093e380bd12f9ac335172ee) · [`777cdd87e7716f07f33960738ca982410167c0c75cf6fa7de6df4c5847f5dc8e`](https://stellar.expert/explorer/testnet/tx/777cdd87e7716f07f33960738ca982410167c0c75cf6fa7de6df4c5847f5dc8e); rejects `SubscriptionPaused (#18)`, `SubscriptionInactive (#17)` | Subscriber controls block charges |
| 8 | Revoke agent policy #21 + spend after | revoke [`5c04503aa10c5b335664064f59a3e1d51f55d0fdb243c3c25b44dc769878640f`](https://stellar.expert/explorer/testnet/tx/5c04503aa10c5b335664064f59a3e1d51f55d0fdb243c3c25b44dc769878640f) · `PolicyRevoked (#9)` | Revoke refunds vault and is terminal |
| 9 | State summary | `stats()` policies 21, plans 14, subscriptions 14; weekly remaining 11 TUSD; books vault 25 TUSD; agent revoked, 0 balance | Cross-checks on-chain state |

Other confirmed beat-1 txs: faucet `19b9cbd8a668f310e1492178968e5af226979f5f5b52d1e6c73cdc4c749baa6c`, create book policy `641c718c6877929627f93fb125c7c821828312e18ae94034346c8468400f56c9`, create agent policy `f1dcbe8c41ea299ddda46a4833d91a0ee2ad7846e7dcd5fe91ed5e9e9eb12a4b`, fund book vault `99ddbeff24344c8f19353db6af1b9f1f4504ea7fab2f86951653622b1b3c0e20`, fund agent vault `a5dc86ca06696c22664983091fe8aeab522e8f7959778e187230d3af5a7da880`.

### On-chain smoke — `npm run smoke`

Last recorded run 2026-12-29T00:59:02Z: **9 confirmed transactions + 4 rejected simulations** (`OverPerTxCap #11`, `MerchantNotAllowed #13`, `ContractPaused #23`, `NotDue #19`). Result: [`deployments/smoke-result.json`](deployments/smoke-result.json).

| Step | Tx hash |
| --- | --- |
| create_policy (#2) | [`336ae6a60a39cbabaaf712a69f5708e926343242a60946e5fadf358ded003b96`](https://stellar.expert/explorer/testnet/tx/336ae6a60a39cbabaaf712a69f5708e926343242a60946e5fadf358ded003b96) |
| fund_policy (10 TUSD) | [`ff9c90d8be0e467e0234fcc443eb9aad261b3c2302b04fc9e197dc7618188d43`](https://stellar.expert/explorer/testnet/tx/ff9c90d8be0e467e0234fcc443eb9aad261b3c2302b04fc9e197dc7618188d43) |
| spend_allowed (1 TUSD) | [`22176fd24a4a12e1cd3b61960ac869bd9efce093d4cff30caab20216135c32ff`](https://stellar.expert/explorer/testnet/tx/22176fd24a4a12e1cd3b61960ac869bd9efce093d4cff30caab20216135c32ff) |
| set_paused(true) | [`1d14df39334fc815570f96ad620f4cd253d0255052c0d45d1338ab3d9235b43c`](https://stellar.expert/explorer/testnet/tx/1d14df39334fc815570f96ad620f4cd253d0255052c0d45d1338ab3d9235b43c) |
| withdraw while paused (1 TUSD) | [`91c84fcf16630a17301f98134c02acb71e8a519774e5f247f4b7076f0fc4cc24`](https://stellar.expert/explorer/testnet/tx/91c84fcf16630a17301f98134c02acb71e8a519774e5f247f4b7076f0fc4cc24) |
| set_paused(false) | [`daab5d4abec66fe41e62faed50112b3a6da8e860980dd8f20b880674b5d211a0`](https://stellar.expert/explorer/testnet/tx/daab5d4abec66fe41e62faed50112b3a6da8e860980dd8f20b880674b5d211a0) |
| create_plan (#2, 0.5 TUSD/day) | [`2a6c151ce533e5c9ea7750ac6a1599bb504b5aff9c637ec0f5c028b7681e01f9`](https://stellar.expert/explorer/testnet/tx/2a6c151ce533e5c9ea7750ac6a1599bb504b5aff9c637ec0f5c028b7681e01f9) |
| subscribe (#2) | [`e16fb4c7d41562fe21830f7fd7ebbe98884f858ede9fd80dd938c92acf2d07eb`](https://stellar.expert/explorer/testnet/tx/e16fb4c7d41562fe21830f7fd7ebbe98884f858ede9fd80dd938c92acf2d07eb) |
| charge (0.5 TUSD) | [`c1f9edeffe968e1d0ea30df3cf7bfdf46539eeb939fb49d64c909c25b2e710ff`](https://stellar.expert/explorer/testnet/tx/c1f9edeffe968e1d0ea30df3cf7bfdf46539eeb939fb49d64c909c25b2e710ff) |

### Browser-verified UI flows (Chrome against live testnet, 2026-12-29)

Recorded in [`PROGRESS.md`](PROGRESS.md):

- Allowed 8 TUSD spend (weekly policy → DemoShop): [`231383aa52410f06935cd5bdbce02138391416c9518009ffb93634ea8ce6c2fe`](https://stellar.expert/explorer/testnet/tx/231383aa52410f06935cd5bdbce02138391416c9518009ffb93634ea8ce6c2fe) — period left 12.00, vault 32.00
- DemoShop Pro 5 TUSD subscription charge: [`5b81a74fcc706ff1f7098f1449d0d303bec006c3ff3fa8175852b8ce93419e77`](https://stellar.expert/explorer/testnet/tx/5b81a74fcc706ff1f7098f1449d0d303bec006c3ff3fa8175852b8ce93419e77); second immediate charge rejected `NotDue #19`
- Subscription pause [`64522a5b0d3c6b3a0846952a7397a2a98da3a63d9c040642b1f8ee5a28ffe8c2`](https://stellar.expert/explorer/testnet/tx/64522a5b0d3c6b3a0846952a7397a2a98da3a63d9c040642b1f8ee5a28ffe8c2), resume [`22bc202b58a74bdc23dc50965c915b1299f3adf3e0647cc72658d42260f55250`](https://stellar.expert/explorer/testnet/tx/22bc202b58a74bdc23dc50965c915b1299f3adf3e0647cc72658d42260f55250), cancel [`3e6810f61e266160ce1616d155494aa44ce9a3880a7dc1e6dce0703d7dfeca64`](https://stellar.expert/explorer/testnet/tx/3e6810f61e266160ce1616d155494aa44ce9a3880a7dc1e6dce0703d7dfeca64)
- Plan publish (DemoShop QA, 3 TUSD/month) [`2a410f7951b5425b75ab652ba7b58cee05d4371bae76fa41755e03a1ac4d1e34`](https://stellar.expert/explorer/testnet/tx/2a410f7951b5425b75ab652ba7b58cee05d4371bae76fa41755e03a1ac4d1e34), subscribe [`c70a589ca463829b993be735a385712a4351c48aeb3241e6e27b4841c5fc4981`](https://stellar.expert/explorer/testnet/tx/c70a589ca463829b993be735a385712a4351c48aeb3241e6e27b4841c5fc4981)
- Owner dashboard: pause/resume, create policy #6, fund 15 TUSD, edit label, top up 5, withdraw all 20, revoke — all confirmed (tx hashes in [`PROGRESS.md`](PROGRESS.md))
- Over-cap $75 rejected `OverPerTxCap #11`; Corner Store rejected `MerchantNotAllowed #13`; Activity page showed 25 confirmed txs, 9 rejected simulations, 16.00 TUSD settled volume at that point

---

## Features

- **On-chain policy engine** — per-tx cap, per-period budget (hour/day/week/month/year; contract accepts 1 hour–366 days), merchant allowlist or allow-all, expiry, pause/resume, edit, top up, withdraw, terminal revoke-and-refund.
- **Per-policy vaults** — tokens live in a contract-held vault per policy; remaining allowance is explicit on-chain state; no `transfer_from` approval dance.
- **One validation path for spends and subscriptions** — `spend` and subscription `charge` share `apply_spend`; a subscription can never bypass a rule.
- **Subscriptions with a hard ceiling** — merchant plans (`create_plan`), opt-in `subscribe`, merchant-signed `charge` using the current plan price (a price hike above the signed per-tx cap reverts `OverPerTxCap #11`), at most once per billing period (`NotDue #19`), subscriber pause/resume/cancel.
- **Admin emergency stop** — `set_paused(admin, bool)` blocks spends and charges but never withdrawals, revokes or cancels.
- **24 typed error codes** — stable numbering, part of the public API, mirrored in SDK and UI.
- **SDK** — `GuardrailClient` / `TokenClient`, scval codec, amount helpers, Guardrail vs TUSD error namespaces, sequence-safe account cache.
- **Judge Mode app** — zero-install, four browser-generated testnet identities (Ada/parent, Maya/teen, DemoShop/merchant, Scout/AI agent), Friendbot funding, TUSD mint, 3 policies, $85 of vaults, 2 plans, 2 subscriptions, 8-step progress, idempotent resume.
- **Owner Dashboard** — summary stats, policy cards with spend progress and vault balance, **Get test USDC** faucet button (mints 10,000 TUSD to the active signer, 60 s per-address cooldown, records a `faucet` activity entry), Top up, Withdraw all, Pause/Resume, Edit rules, Revoke & refund, New policy, Blocked attempts, On-chain proof.
- **Allowance view** — remaining budget ring, vault/per-purchase/spent stats, allowlist and expiry chips, additional policies, recent purchases, plain-language "what you can do".
- **Checkout** — pay as Maya or Scout, 4 merchant tiles with allowlist indicators, amount presets, **Check against the contract** (simulation-only, exact error code + hint), stale verdict reset when spender/policy/merchant/amount changes, Pay (real tx), Quick attacks ($75 over cap, Corner Store, $999), human-readable contract/network errors, paying-as info card.
- **Subscriptions page** — merchant plans with subscriber counts, publish plan, **Pause/Activate** plan toggle (merchant-signed `update_plan`; Subscribe disabled on paused plans), subscribe modal filtered to eligible policies, subscriptions list with due/active/paused/cancelled status, Charge now, pause/resume/cancel, recent charges.
- **Activity** — session list with confirmed/rejected filters, kind chips, simulation chips, error badges, Stellar Expert links, live chain volume and totals.
- **About & contracts** — contract IDs with copy/explorer links, network + version, session actors with balances, Reset demo, enforcement explainer, all 24 error codes. Reachable from the desktop sidebar and the mobile bottom nav (`About`).
- **Responsive shell** — desktop sidebar and mobile bottom nav with Policies, Allowance, Checkout, Subs (Subscriptions), Activity and About; Landing `v1.0.0` links to the GitHub repository.
- **Optional backend** — Fastify REST API, contract event decoder, prepared-XDR faucet with 60 s cooldown, signature-preserving fee-bump relayer.

For every control with click paths, defaults, limits, and the honest list of dead/unwired controls, see [`docs/FEATURE-GUIDE.md`](docs/FEATURE-GUIDE.md).

---

## Five-minute Judge Mode walkthrough

1. **Landing** (`/`) — read what gets created; click **Launch Judge Mode** (or **Continue with Judge Mode** if demo keys exist). Watch the eight setup steps finish, then the app opens **Policies**.
2. **Policies** (`#/dashboard`) — three seeded policies: *Maya — weekly allowance* ($10/purchase, $20/week, DemoShop only, $40 vault), *Maya — book budget* ($15/purchase, $25/month, DemoShop + BookNook, $25 vault), *Scout — API budget* ($2/purchase, $20/month, any merchant, $20 vault). Try **Get test USDC** (mints to the active signer; 60 s cooldown), **New policy**, **Top up**, withdraw (icon), pause/resume, edit (gear), or revoke (trash → confirm). Each confirmed action gives a Stellar Expert link; rejected attempts appear under **Blocked attempts**.
3. **Allowance** (`#/allowance`) — remaining period budget ring read live from chain, per-purchase limit, vault balance, allowlist, expiry, recent purchases. Switch the active signer to Scout to see the agent's view.
4. **Checkout** (`#/checkout`) — as Maya buy from **DemoShop**, amount **$8**, click **Check against the contract** (green Allowed), then **Pay 8 USDC** (real tx; vault drops). Use **Quick attacks** → **Over the per-purchase cap** ($75) → Check → red `Error #11 · OverPerTxCap`; **Merchant not on allowlist** (Corner Store) → `Error #13 · MerchantNotAllowed`.
5. **Subscriptions** (`#/subscriptions`) — seeded plans *DemoShop Pro* ($5/month) and *DemoShop Plus* ($9/month); subscriptions both "due now". Pause/Activate a plan, **Charge now** on DemoShop Pro succeeds once; a second immediate **Charge now** rejects `NotDue #19`. Pause → charge rejects `SubscriptionPaused #18`; resume; cancel → future charges `SubscriptionInactive #17`. Publish a **New plan** and subscribe from an eligible policy.
6. **Pause / revoke** (back on **Policies**) — pause a policy, try a purchase → `PolicyPaused #8`; resume restores it. **Revoke** refunds the remaining vault and is terminal; future spends reject `PolicyRevoked #9`.
7. **Activity** (`#/activity`) — filter **All / Confirmed / Rejected / Purchases / Subscriptions**. Confirmed rows link to Stellar Expert; rejected rows show the contract error code and a "simulation" chip.
8. **About & contracts** (`#/about`) — reachable from the desktop sidebar or the mobile bottom-nav **About** item: contract IDs, network, version, session actors and balances, all 24 error codes, and **Reset demo / clear browser keys**.

---

## Run locally

Prerequisites: Node.js 22+ with npm. Contract build/tests also need Rust stable with the `wasm32v1-none` target (repo-local toolchain under `.toolchain/`; on Windows dot-source `.\scripts\env.ps1` first).

```powershell
npm install          # install workspace dependencies (sdk, server, app)
npm run dev          # start the web app (Vite, usually http://localhost:5173)
npm run build        # vite production build (verified: 678 modules transformed)
npm run preview      # serve app/dist on http://localhost:4173
npm run typecheck    # sdk + server + app, tsc --noEmit
npm test             # 115 SDK tests + 27 server tests (vitest)
npm run dev:server   # optional Fastify backend on PORT (default 3000)
```

Contracts:

```powershell
. .\scripts\env.ps1                                    # Windows: repo-local Rust toolchain
cargo test -p guardrail --target x86_64-pc-windows-gnu --lib   # 47/47 host tests
npm run test:contracts                                 # cargo test --workspace
npm run build:wasm                                     # stellar contract build (requires Stellar CLI v30.0.0+)
```

`npm run build:wasm` requires Stellar CLI v30.0.0+; the repo-local Rust toolchain alone is not enough because soroban-sdk 30.1 refuses a bare `cargo build` for wasm without `STELLAR_CLI_VERSION`.

Live testnet scripts:

```powershell
npm run smoke        # node scripts/smoke.mjs — needs repo-local .stellar identities (deployer/fund1/fund2/fund3) and stellar CLI
npm run e2e          # node scripts/e2e-demo.mjs — fresh ephemeral keys, no secrets needed
npm run verify       # node scripts/verify.mjs — read-only judge verification
npm run deploy       # node scripts/deploy.mjs — defaults to --dry-run; see below
```

Environment variables:

- `smoke.mjs`: optional `GUARDRAIL_CONTRACT_ID`, `TUSD_CONTRACT_ID`, `STELLAR_CONFIG_DIR`, `STELLAR_BIN`, `STELLAR_RPC_URL`, `SMOKE_RESULT_PATH`.
- `e2e-demo.mjs`: optional `GUARDRAIL_CONTRACT_ID`, `TUSD_CONTRACT_ID`, `STELLAR_RPC_URL`, `HORIZON_URL`, `FRIENDBOT_URL`, `E2E_RESULT_PATH`; refuses non-testnet passphrase/network.
- `server`: `PORT`, `CONTRACT_ID`, `TOKEN_ID`, `RPC_URL`, `NETWORK_PASSPHRASE`, `READ_SOURCE`, `FAUCET_SEED`, `FEE_PAYER_SEED` (defaults from `deployments/testnet.json`).

### `npm run deploy` (`scripts/deploy.mjs`)

Reproducible testnet deploy using **only** the repo-local `.stellar` identity directory (never global `~/.config/stellar`):

- `node scripts/deploy.mjs --dry-run` (default): validates the wasm artifact and repo-local `deployer` identity, prints the exact `stellar contract deploy` command and post-deploy `version()` check, changes nothing. Verified on 2026-12-29: wasm 27,596 bytes / sha256 `99ca93a3…` matches recorded deployment, deployer `GBRRRRJB…`, dry run complete with no files changed.
- `node scripts/deploy.mjs --execute`: requires `STELLAR_DEPLOY_OK=1`; backs up `deployments/testnet.json`, deploys, parses the new contract id, updates `testnet.json` (id, wasmHash, wasmSizeBytes, deployTx, deployedAt, url), runs the read-only `version()` check, and reminds you to update `app/src/deployments.json` and re-run smoke/e2e/verify.
- Env: `STELLAR_BIN` (path to stellar CLI), `STELLAR_DEPLOY_OK=1` for execute only.

### `npm run verify` (`scripts/verify.mjs`)

Read-only, one-command judge verification; signs/submits nothing and never reads or prints secrets.

```powershell
node scripts/verify.mjs --offline   # local checks only
node scripts/verify.mjs             # local + live testnet checks
```

- Local checks: Node/npm runtime, `deployments/testnet.json` fields and 64-hex deploy hashes, recorded smoke (9 txs/4 rejections) and e2e (9 beats/17 txs/7 rejections) result files, `app/src/deployments.json` matches `testnet.json`, wasm artifact sha256 matches recorded deployment.
- Live checks (unless `--offline`): RPC `getHealth`, contract `version()` = `guardrail-1.0.0`, `stats()`, token `decimals()` = 7, recorded e2e tx hashes are SUCCESS, and the hosted app URL is reachable (warning only if unreachable).
- Flags: `--offline`, `--help`; env `GUARDRAIL_RPC_URL` overrides RPC; exit code 0 if no check FAILed (WARN/SKIP allowed), 1 otherwise.
- Recorded 2026-12-31 in this workspace: `--offline` → **PASS 7, FAIL 0, WARN 0, SKIP 6** (21.0 s); live run → **PASS 13, FAIL 0, WARN 0, SKIP 0** (31.0 s): RPC healthy (ledger 6538012), version `guardrail-1.0.0`, `stats()` policies 37 / plans 28 / subscriptions 24 / volume 25 TUSD, token decimals 7, 3/3 recorded e2e txs SUCCESS, wasm sha256 match, app URL HTTP 200.

---

## Contract model and enforcement

Entrypoints (`contracts/guardrail`):

- **Policies:** `create_policy`, `update_policy`, `pause_policy`, `resume_policy`, `revoke_policy`, `fund_policy`, `withdraw`, `spend`; views `can_spend`, `policy_status`, `get_policy`, `list_policies`, `list_subject_policies`.
- **Subscriptions:** `create_plan`, `update_plan`, `subscribe`, `charge`, `pause_subscription`, `resume_subscription`, `cancel_subscription`; views `get_plan`, `list_plans`, `get_subscription`, `list_subscriptions`, `list_plan_subs`, `is_due`.
- **Admin / metadata:** `__constructor(admin)`, `version`, `admin`, `set_paused(admin, paused)`, `stats`.

Validation order in `spend` / `charge` (shared `apply_spend`):

1. contract emergency stop (`ContractPaused #23`)
2. policy revoked (`PolicyRevoked #9`) — policy existence checked first (`PolicyNotFound #2`)
3. policy paused (`PolicyPaused #8`)
4. expired (`PolicyExpired #10`)
5. amount > 0 (`InvalidAmount #5`)
6. amount ≤ per-tx cap (`OverPerTxCap #11`)
7. merchant on allowlist or allow-all (`MerchantNotAllowed #13`)
8. period rollover when `now >= period_start + period_seconds`; period_spent + amount ≤ period cap (`OverPeriodCap #12`)
9. vault balance ≥ amount (`InsufficientBalance #14`)
10. transfer TUSD vault → merchant atomically and emit event

Subscription checks: plan active (`PlanInactive #20`), token match (`TokenMismatch #16`), subscriber is policy owner or subject (`NotAuthorized`/`NotPolicyOwner`), merchant allowlisted, plan price fits per-tx and period caps, no duplicate active (policy, plan) (`AlreadySubscribed #24`), charge not due (`NotDue #19`), subscription active (`SubscriptionInactive #17`) / not paused (`SubscriptionPaused #18`), only subscriber or policy owner can change (`NotSubscriber #22`). `revoke_policy` is terminal, refunds the remaining vault, and a second revoke returns `AlreadyRevoked #21`. `withdraw` is owner-only and is **not** blocked by pause or emergency stop. `set_paused` never blocks withdrawals, revokes or cancels. Data lives in persistent storage with TTL bumps (threshold 30 days, extend 120 days).

### Error codes (24)

| # | Name | # | Name |
| --- | --- | --- | --- |
| 1 | `NotAuthorized` | 13 | `MerchantNotAllowed` |
| 2 | `PolicyNotFound` | 14 | `InsufficientBalance` |
| 3 | `PlanNotFound` | 15 | `NotPolicyOwner` |
| 4 | `SubscriptionNotFound` | 16 | `TokenMismatch` |
| 5 | `InvalidAmount` | 17 | `SubscriptionInactive` |
| 6 | `InvalidCaps` | 18 | `SubscriptionPaused` |
| 7 | `InvalidPeriod` | 19 | `NotDue` |
| 8 | `PolicyPaused` | 20 | `PlanInactive` |
| 9 | `PolicyRevoked` | 21 | `AlreadyRevoked` |
| 10 | `PolicyExpired` | 22 | `NotSubscriber` |
| 11 | `OverPerTxCap` | 23 | `ContractPaused` |
| 12 | `OverPeriodCap` | 24 | `AlreadySubscribed` |

TUSD token errors are a separate namespace in the SDK: `1 NotAdmin`, `2 TokenInvalidAmount`, `3 TokenInsufficientBalance`, `4 InsufficientAllowance`, `5 FaucetCooldown`, `6 NegativeNotAllowed`. Meanings and hints are in [`docs/FEATURE-GUIDE.md`](docs/FEATURE-GUIDE.md#contract-error-codes) and the in-app About page.

---

## Tests and CI

| Check | Result | Evidence |
| --- | --- | --- |
| Contract host tests | **47/47 passed** | `cargo test -p guardrail --target x86_64-pc-windows-gnu --lib`, re-run 2026-12-31 |
| SDK tests (vitest) | **115/115 passed** (3 files) | `npm test`, re-run 2026-12-31 |
| Server tests (vitest) | **27/27 passed** (2 files) | `npm test`, re-run 2026-12-31 (one combined run hit a 5 s timeout on `/api/health` under parallel load; isolated re-run passed 27/27) |
| Typecheck | Clean across sdk/server/app | `npm run typecheck`, re-run 2026-12-31 |
| App production build | Passed, **678 modules** | `npm run build`, re-run 2026-12-31 (same bundle hash as live Pages) |
| Deployed bytecode | 27,596 bytes, sha256 `99ca93a3…` matches on-chain and HEAD build | `deployments/testnet.json`, `scripts/verify.mjs` |
| On-chain smoke | 9 confirmed txs + 4 rejected simulations | `deployments/smoke-result.json` (recorded 2026-12-29) |
| End-to-end demo | 9/9 beats, 17 confirmed txs + 7 rejected simulations | `deployments/e2e-result.json` (recorded 2026-12-29) |
| `verify --offline` | PASS 7, FAIL 0, WARN 0, SKIP 6 (21.0 s) | run 2026-12-31 in this workspace |
| `verify` live | PASS 13, FAIL 0, WARN 0, SKIP 0 (31.0 s) | run 2026-12-31; ledger 6538012, stats 37/28/24, 25 TUSD volume, wasm sha256 match, hosted app HTTP 200 |
| Browser flows | Owner dashboard, Allowance, Checkout, Subscriptions, Activity, Judge Mode seed/resume/reset verified in Chrome against testnet | `PROGRESS.md` |

CI workflow `.github/workflows/ci.yml` defines 4 jobs: `contracts` (host tests + `wasm32v1-none` release build via Stellar CLI + artifact), `sdk`, `server`, `app` (typecheck + tests + build); `.github/workflows/contracts.yml` runs on contract-path changes. GitHub Actions run **52959824845** on commit **85867ea** (workflow fix) passed all jobs. Earlier runs `4d49d6c`, `a21821c`, `fc83d9c` passed `sdk`, `server`, `app` and failed the `contracts` job at **Build release wasm** (soroban-sdk 30.1 requires Stellar CLI v30).

---

## Security, trust model and production readiness

- **Testnet only.** No mainnet deployment, no audit, no real-money use. TUSD is a demo token with an open faucet.
- **Embedded demo signer.** v1.0 generates ed25519 keys in the browser and stores them in `localStorage` (`guardrail.demo.v1`) — clearly labelled testnet-only. There is no Freighter/Wallet Kit adapter or WebAuthn passkey signer yet (roadmap).
- **Hosted app has no backend in the path.** The app reads/writes Soroban RPC directly, so an unavailable server cannot break the demo. The Fastify API is tested independently and is **not** wired into the hosted app.
- **Judge Mode cold-seed timing.** Landing copy says "about 50 seconds", matching measurement. Cold-browser acceptance on the live GitHub Pages app on 2027-01-01: two consecutive fresh-context runs reached `seededAt` in **47.33 s** and **48.97 s** from clicking Launch Judge Mode (dashboard loaded 51.1 s / 52.05 s), both under the `<60 s` target, with 8/8 steps, 10 confirmed txs each, 11 activity entries, 0 page errors, idempotent reload and working Reset demo (`deployments/cold-seed-result.json`, `deployments/cold-seed-dashboard.png`). The earlier 2026-12-29 run under parallel load measured 92.27 s end-to-end and is kept as `previousRun` history in the same file. Reload/resume of an existing seed is fast (~0.7 s) and idempotent.
- **Judge Mode depends on Friendbot.** If Friendbot rate-limits, seeding stops with an explicit error toast; wait a few seconds and retry — existing objects are reused.
- **Dead / unwired UI controls.** The edit-policy **Spender** dropdown is disabled (the subject is fixed at creation; `update_policy` cannot change it); there is no UI to edit a plan's name, price or billing period (Pause/Activate toggles `active`; `update_plan` accepts price/period in contract/SDK only) and no UI for admin `set_paused` (exercised by `smoke.mjs`); only DemoShop is a signable merchant (BookNook, WeatherAPI, Corner Store are allowlist targets only). The Landing `v1.0.0` link opens the GitHub repo; About is in the mobile bottom nav; the Dashboard **Get test USDC** button mints to the active signer and records a `faucet` activity entry.
- **Signer behaviour.** Dashboard policy actions, vault top-up, subscription subscribe/pause/resume/cancel, and Reset always sign as Ada (parent); **Charge now** signs as DemoShop; Checkout signs as the chosen payer (Maya or Scout). The Subscribe modal shows a signer hint; other parent-signed actions do not.
- **Session history is browser-local.** Confirmed/rejected counters, Blocked attempts, On-chain proof, and Activity rows are `localStorage` (newest 200 entries); rejected attempts are simulation-only reverts with no tx hash. Chain volume and on-chain totals are read live from the contract.
- **UI conveniences with caveats.** Checkout "Empty the vault" ($999) hits `OverPerTxCap #11` first with default caps (per-tx check precedes balance); Withdraw is all-or-nothing in the UI (contract supports partial); "Charge now" is clickable when not due to demonstrate `NotDue #19`.
- **Reset demo is local only.** It clears browser keys, activity, and cached chain data; on-chain policies/subscriptions remain on testnet but become orphaned.
- **CI status.** GitHub Actions run [#52959824845](https://github.com/eleven-smg/guardrail/actions/runs/52959824845) on commit `85867ea` passed all 4 jobs (contracts test + wasm build, sdk, server, app). Earlier runs `4d49d6c`, `a21821c`, `fc83d9c` passed sdk/server/app and failed only contracts at **Build release wasm** (soroban-sdk 30.1 requires Stellar CLI v30).
- **Submission upload.** Submitted and verified on 2027-01-01: DoraHacks BUIDL **57891** (application **63648**, Stellar Hacks: Full Orbit, track 4848) with live URL, repo URL, demo video link, contract explorer link and README link. Live description updated to a 4-paragraph version with **The opportunity**, **What this addresses** and **Production readiness** sections and current test/build facts. Anonymous API checks, public page and refreshed screenshot `docs/submission/dorahacks-buidl-57891.png` verified; proof in `docs/submission/dorahacks-submission.json`.
- **Docs cross-links.** `docs/tour/onboarding.html` is a self-contained offline tour; `demo-video.mp4` is the recorded walkthrough (see [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md) for the shot list). `npm run deploy` defaults to dry-run; real deployment requires `STELLAR_DEPLOY_OK=1` and the repo-local `deployer` identity.

---

## Roadmap and status

See [`ROADMAP.md`](ROADMAP.md) and [`PROGRESS.md`](PROGRESS.md) for the living checklist and evidence. Summary at v1.0.0:

- **Done:** contract policy + subscription engine, 47 tests, wasm build matching deployed bytecode, testnet deployment, SDK (115 tests), optional server (27 tests), app (typecheck/build), on-chain smoke (9 txs + 4 rejections), 9-beat E2E (17 txs + 7 rejections), browser-verified UI flows, Judge Mode seed/resume/reset, deploy/verify scripts, docs set, hosted app URL reachable (HTTP 200), tour + demo video present in repo (release `4d49d6c`, tag `v1.0.0`), UX hardening (faucet, mobile About, plan Pause/Activate, human-readable errors, stale verdict reset).
- **Fresh-clone verification (2027-01-01):** a fresh clone of commit `2c82ec4` in `%TEMP%\opencode\guardrail-cleanclone` (`npm install`, contract tests **47/47**, SDK tests **115/115**, server tests **27/27**, app typecheck and production build **678 modules**) passed. Clean-clone residual from the 2026-12-31 audit is resolved.
- **Production readiness notes:** no UI for plan price/period edit or admin pause, server API not consumed by app. CI workflow verified green; P4-T5 cold-seed acceptance passed 2027-01-01 (landing copy now says ~50 s); DoraHacks BUIDL 57891 submitted and verified 2027-01-01.

## License

MIT — see [LICENSE](LICENSE).
