# Guardrail

**Programmable spending rules for smart accounts on Stellar.** Set the rules once. Money follows them.

Guardrail lets an owner (a parent, a team lead, or an AI-agent operator) give a subject (a teen, a teammate, or an autonomous agent) an on-chain **policy**: a per-purchase cap, a per-period budget, a merchant allowlist, and an expiry. Funds sit in a per-policy vault held by a Soroban contract. Every one-off payment (`spend`) and every recurring subscription charge (`charge`) runs the same on-chain rule check and reverts with a typed error code if a limit is broken. Owners can pause, resume, edit, top up, withdraw, or permanently revoke-and-refund a policy.

Deployed and tested on **Stellar Testnet** only. The demo token is **Test USDC (TUSD)**, a purpose-built testnet token, not real USDC.

- Guided feature reference: [`docs/FEATURE-GUIDE.md`](docs/FEATURE-GUIDE.md)
- Guided tour: [`docs/tour/onboarding.html`](docs/tour/onboarding.html) (open by double-click)
- Hackathon submission: [`SUBMISSION.md`](SUBMISSION.md)
- Demo video script + recording checklist: [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md)
- Release notes: [`CHANGELOG.md`](CHANGELOG.md)
- Original design and decisions: [`MAP.md`](MAP.md), [`DECISIONS.md`](DECISIONS.md), [`ROADMAP.md`](ROADMAP.md), [`BACKLOG.md`](BACKLOG.md)

---

## Deployed contracts (Stellar Testnet)

Network passphrase: `Test SDF Network ; September 2015`
Soroban RPC: `https://soroban-testnet.stellar.org`
Horizon: `https://horizon-testnet.stellar.org`
Explorer: `https://stellar.expert/explorer/testnet`

| Contract | Contract ID | Deploy transaction | Details |
| --- | --- | --- | --- |
| Guardrail policy engine | `CBXDUQIFG7MUQ3B7ZKI7WEHHYKNAH7DPE5XDOMHJIAS5SV4W5N5LPIBL` | `983f456b47a4b9eb2644d6f03b52d3fcd9acee93cd015c9c251ea7d483e5eed3` | `version()` = `guardrail-1.0.0`; wasm 27,596 bytes, sha256 `99ca93a3d1add907756abf9dcc24f96b46c4dc4d7e947b8549289c7ec90fdff2` (matches on-chain bytecode); deployed 2026-12-27T03:29:15Z |
| Test USDC (TUSD) | `CBHJCT32QTBFTCW7MMUV4UYRHFYYWCFRVTXPGR3FFY6X2W3SGFMJOGYQ` | `7fa73471b06d20e91319ec76a67d798614477024160ccfc04ce4feb495a7f158` | SEP-41 style test token, 7 decimals, symbol `TUSD`, open faucet (100,000 TUSD per faucet call, 60 s cooldown per address) |

Admin / deployer: `GBRRRRJBHQLX57QEIZQRRPEXBWM6UJC5BN4UH3WOVT3SLY7V6EQ7LR7Z`
Machine-readable deployments: [`deployments/testnet.json`](deployments/testnet.json) and [`app/src/deployments.json`](app/src/deployments.json).

---

## Architecture

```text
Browser (Vite + React + Tailwind) -- self-custody, zero install
  - embedded ed25519 signer (4 throwaway demo keys in localStorage, testnet only)
  - direct Soroban RPC reads/writes/writes via @stellar/stellar-sdk
  - Judge Mode seeds parent + teen + merchant + AI agent + 3 policies + 2 subscriptions
        |
        | simulate / sign / submit
        v
Stellar Testnet
  - Soroban RPC + Horizon
  - Guardrail contract (policy + subscription modules, per-policy vaults)
  - Test USDC (TUSD) token contract
        ^
        | optional, tested independently (not required by the web app)
server/ (Fastify + TypeScript)
  - GET /api/health, /api/stats, /api/policies, /api/plans, /api/subscriptions, /api/activity
  - POST /api/faucet (prepared TUSD faucet tx XDR, 60 s per-address limit)
  - POST /api/relay (fee-bump or fee-repriced submission, preserves inner signatures)
```

The web app talks directly to Soroban RPC for every read and write; no backend is required for Judge Mode. The Fastify server is an additional tested artifact for indexing, REST reads, faucet preparation, and fee-bump relaying. The current app does not call the server (the `VITE_API_URL` config field is present but unused), so the demo cannot be broken by an unavailable backend.

Repository layout:

- `contracts/guardrail/` — Soroban policy + subscription contract, typed errors, events, 47 host tests
- `contracts/dusdc/` — Test USDC (TUSD) token contract
- `sdk/` — TypeScript SDK (`@guardrail/sdk`) for all contract calls, views, error decoding, TUSD client
- `server/` — Fastify REST API, event decoder, faucet, fee-bump relayer (`@guardrail/server`)
- `app/` — Vite + React + Tailwind demo UI (`@guardrail/app`)
- `scripts/` — `smoke.mjs` (on-chain smoke), `e2e-demo.mjs` (9-beat end-to-end pass), `env.ps1` (repo-local Rust toolchain)
- `deployments/` — testnet deployment metadata and recorded run results (`smoke-result.json`, `e2e-result.json`)
- `docs/` — feature guide and offline guided tour

---

## Quick start (verified commands)

Prerequisites: Node.js 22+ with npm. For contract builds/tests you also need Rust stable with the `wasm32v1-none` target (the repo has a local toolchain under `.toolchain/`; on Windows dot-source `.\scripts\env.ps1` first).

```powershell
npm install          # install workspace dependencies (sdk, server, app)
npm run dev          # start the web app on Vite's local URL (usually http://localhost:5173)
```

Open the app and click **Launch Judge Mode** (or **Continue with Judge Mode** if this browser already has demo keys). Judge Mode creates four throwaway testnet wallets in your browser, funds them from Friendbot, mints test TUSD, publishes three policies and two subscription plans, and opts into two subscriptions. No keys to install, no wallet extension required.

Production build and local preview:

```powershell
npm run build        # vite build (verified: 678 modules transformed)
npm run preview      # serves app/dist on http://localhost:4173
```

Typecheck and unit tests (verified 2026-12-29 in this workspace):

```powershell
npm run typecheck    # sdk + server + app, tsc --noEmit clean
npm test             # 115 SDK tests (3 files) + 27 server tests (2 files)
```

Contract tests and wasm build (Rust):

```powershell
. .\scripts\env.ps1                                    # Windows: repo-local Rust toolchain
cargo test -p guardrail --target x86_64-pc-windows-gnu --lib   # 47/47 host tests (recorded 2026-12-29)
cargo build --workspace --target wasm32v1-none --release
```

On Linux/macOS CI, the equivalent command is `cargo test --workspace -- --nocapture` with the `wasm32v1-none` target installed (see `.github/workflows/ci.yml`).

Live testnet integration script (requires network access and Friendbot):

```powershell
npm run e2e          # node scripts/e2e-demo.mjs
```

Last recorded run: 2026-12-29T15:58:13Z, 9/9 beats passed on Stellar Testnet, 17 confirmed transactions, 7 rejected simulations (`OverPerTxCap #11`, `MerchantNotAllowed #13`, `PolicyPaused #8`, `NotDue #19`, `SubscriptionPaused #18`, `SubscriptionInactive #17`, `PolicyRevoked #9`). Result: [`deployments/e2e-result.json`](deployments/e2e-result.json).

On-chain smoke script:

```powershell
$env:GUARDRAIL_CONTRACT_ID="CBXDUQIFG7MUQ3B7ZKI7WEHHYKNAH7DPE5XDOMHJIAS5SV4W5N5LPIBL"
npm run smoke        # node scripts/smoke.mjs
```

Last recorded run: 2026-12-29T00:59:02Z, 9 confirmed transactions + 4 simulation rejections (`OverPerTxCap #11`, `MerchantNotAllowed #13`, `ContractPaused #23`, `NotDue #19`). See [`deployments/testnet.json`](deployments/testnet.json) (`smoke.txs`) and [`deployments/smoke-result.json`](deployments/smoke-result.json).

Optional backend:

```powershell
npm run dev:server   # Fastify on PORT (default 3000); see server/README notes below
```

Useful environment variables for the server: `PORT`, `CONTRACT_ID`, `TOKEN_ID`, `RPC_URL`, `NETWORK_PASSPHRASE`, `READ_SOURCE`, `FAUCET_SEED`, `FEE_PAYER_SEED`. Defaults come from `deployments/testnet.json`. The server never logs or needs the app's demo keys; `FAUCET_SEED` / `FEE_PAYER_SEED` are optional server-side signers.

> Not implemented in this repository yet: `npm run deploy` (`scripts/deploy.mjs`) and `npm run verify` (`scripts/verify.mjs`) are listed in `package.json` but those files are missing. Do not rely on them. To redeploy, use the Stellar CLI and the build/deploy steps in `MAP.md` / `ROADMAP.md`, or add the missing scripts (tracked as P8-T1). A hosted live URL is also not published yet (P6-T4).

---

## Five-minute walkthrough

1. **Landing / Judge Mode** (`/`): read what gets created, click **Launch Judge Mode**. Watch the eight setup steps complete. When finished the app opens **Policies** (`#/dashboard`).
2. **Owner dashboard** (`Policies`): see three seeded policies — Maya's weekly allowance ($10 per purchase / $20 per week / $40 vault, DemoShop only), Maya's book budget ($15 per purchase / $25 per month / $25 vault, DemoShop + BookNook), and Scout's API budget ($2 per purchase / $20 per month / $20 vault, any merchant). Try **New policy**, **Top up**, the withdraw icon, pause/resume, edit (gear), or revoke (trash, with confirmation). Each confirmed action shows a Stellar Expert testnet link; rejected attempts appear under **Blocked attempts**.
3. **Allowance** (`#/allowance`, or switch the active signer to Scout): see the ring of remaining period budget read live from chain, the per-purchase limit, vault balance, allowlist, expiry, and recent purchases for Maya (or Scout when Scout is the active signer). Click **Make a purchase** to jump to Checkout.
4. **Checkout** (`#/checkout`): as Maya, buy from **DemoShop**, amount **$8**, click **Pay $8** — succeeds on-chain and the vault drops. Then use **Quick attacks** → **Over the per-purchase cap** ($75) and click **Check against the contract** or **Pay** — the contract rejects it (`OverPerTxCap #11`) during simulation, no funds move. Use **Merchant not on allowlist** (Corner Store) to see `MerchantNotAllowed #13`.
5. **Subscriptions** (`#/subscriptions`): see the seeded plans **DemoShop Pro** ($5/month) and **DemoShop Plus** ($9/month) and the two active subscriptions. Click **Charge now** on a subscription that is `due now` (DemoShop Pro) — succeeds once, then a second **Charge now** rejects with `NotDue #19` because a period has not passed. Pause/resume or cancel with the icon buttons; publish a **New plan** and subscribe from an eligible policy.
6. **Pause / Revoke** (back on **Policies**): pause a policy, try a purchase as that subject — rejected with `PolicyPaused #8`. Resume to allow spending again. **Revoke** is permanent and refunds the remaining vault balance to the owner; further spends reject with `PolicyRevoked #9`.
7. **Activity** (`#/activity`): filter **All / Confirmed / Rejected / Purchases / Subscriptions**. Confirmed rows link to real tx hashes on Stellar Expert; rejected rows show the contract error code and explain that they were rejected during simulation before submission.
8. **About & contracts** (`About & contracts` in the desktop sidebar, or `#/about`): copy contract IDs, open the explorer, inspect all 24 contract error codes, see the four session actors and their TUSD balances, and use **Reset demo / clear browser keys** to start fresh.

---

## Contract model and enforcement

Contract entrypoints (Soroban crate `contracts/guardrail`):

- Policies: `create_policy`, `update_policy`, `pause_policy`, `resume_policy`, `revoke_policy`, `fund_policy`, `withdraw`, `spend`, views `can_spend`, `policy_status`, `get_policy`, `list_policies`, `list_subject_policies`
- Subscriptions: `create_plan`, `update_plan`, `subscribe`, `charge`, `pause_subscription`, `resume_subscription`, `cancel_subscription`, views `get_plan`, `list_plans`, `get_subscription`, `list_subscriptions`, `list_plan_subs`, `is_due`
- Admin / metadata: `__constructor(admin)`, `version`, `admin`, `set_paused(admin, paused)`, `stats`

A policy is a vault: `fund_policy` moves TUSD into the contract-owned vault for that policy; `spend` moves vault → merchant after validation; `revoke_policy` refunds the remaining balance to the owner and is terminal. `charge` runs the same policy check before paying the merchant, at most once per billing period.

Enforcement order in `spend` / `charge`:

1. policy exists and not revoked (`PolicyNotFound #2`, `PolicyRevoked #9`)
2. contract emergency stop not engaged (`ContractPaused #23`)
3. policy not paused (`PolicyPaused #8`)
4. not expired (`PolicyExpired #10`)
5. amount > 0 (`InvalidAmount #5`)
6. amount <= per-purchase cap (`OverPerTxCap #11`)
7. merchant on allowlist or allow-all (`MerchantNotAllowed #13`)
8. roll the period if due, then period_spent + amount <= period cap (`OverPeriodCap #12`)
9. vault balance >= amount (`InsufficientBalance #14`)
10. transfer TUSD vault → merchant and emit event; any failure reverts atomically with the typed error code

Subscription-specific checks: subscription active (`SubscriptionInactive #17`), not paused (`SubscriptionPaused #18`), due (`NotDue #19`), plan active (`PlanInactive #20`), token match (`TokenMismatch #16`), duplicate active subscription rejected (`AlreadySubscribed #24`), only subscriber or policy owner can change a subscription (`NotSubscriber #22`). Full error table: [`docs/FEATURE-GUIDE.md`](docs/FEATURE-GUIDE.md#contract-error-codes) and the in-app About page.

Data is stored in Soroban persistent storage with TTL bumps (threshold 30 days, extend 120 days) and instance TTL bumps on entrypoints.

---

## SDK (`@guardrail/sdk`)

The SDK is browser-safe and depends only on `@stellar/stellar-sdk`. It is used by the app, server, and scripts.

```ts
import { GuardrailClient, TokenClient, Keypair, toStroops, formatMoney } from '@guardrail/sdk';

const client = new GuardrailClient({
  contractId: 'CBXDUQIFG7MUQ3B7ZKI7WEHHYKNAH7DPE5XDOMHJIAS5SV4W5N5LPIBL',
  tokenId: 'CBHJCT32QTBFTCW7MMUV4UYRHFYYWCFRVTXPGR3FFY6X2W3SGFMJOGYQ',
  readSource: 'G...funded-testnet-account',
});

const status = await client.getPolicyStatus(19n);        // remainingPeriod, remainingTx, ...
const ok = await client.canSpend(19n, 'G...merchant', toStroops('4'), 'G...subject');

// Prepare -> sign -> submit (prepare simulates first and throws ContractRejection with code/name/hint)
const tx = await client.prepareSpend(19n, 'G...subject', 'G...merchant', toStroops('4'));
client.sign(tx, Keypair.fromSecret('S...testnet-only'));
const result = await client.submit(tx);
console.log(result.hash, formatMoney(status.remainingPeriod));
```

Client methods: reads (`getPolicy`, `getPolicyStatus`, `listPolicies`, `listSubjectPolicies`, `canSpend`, `getPlan`, `listPlans`, `getSubscription`, `listSubscriptions`, `listPlanSubs`, `isDue`, `stats`, `version`, `contractPaused`) and transaction builders (`prepareCreatePolicy`, `prepareUpdatePolicy`, `preparePause`, `prepareResume`, `prepareRevoke`, `prepareFund`, `prepareWithdraw`, `prepareSpend`, `prepareCreatePlan`, `prepareUpdatePlan`, `prepareSubscribe`, `prepareCharge`, `preparePauseSubscription`, `prepareResumeSubscription`, `prepareCancelSubscription`), plus `prepare`, `sign`, `submit`, `signAndSend`, `setReadSource`. `TokenClient` provides `balance`, `decimals`, `symbol`, `prepareFaucet`, `prepareTransfer`, `signAndSend`. Error decoding is in `CONTRACT_ERRORS` (24 Guardrail codes), `TOKEN_ERRORS` (6 TUSD codes), `ContractRejection`, `parseErrorCode`, `explainError`.

---

## Backend API (`server/`)

Start with `npm run dev:server` (or `npm start -w @guardrail/server`). Default port `3000`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | `{ status: "ok", timestamp, network }` — no chain call |
| GET | `/api/stats` | Contract stats; optional `?source=G...` read source (defaults to `READ_SOURCE` / deployer) |
| GET | `/api/policies?owner=G...` | List policies owned by `owner` |
| GET | `/api/plans?merchant=G...` | List plans published by `merchant` |
| GET | `/api/subscriptions?subscriber=G...` | List subscriptions for `subscriber` |
| GET | `/api/activity` | Decoded contract events from Soroban RPC `getEvents`; query `contract`, `startLedger`, `limit` (1–100) |
| POST | `/api/faucet` | Body `{ "to": "G..." }` → prepared TUSD faucet tx XDR (`txXdr`), 60 s per-address cooldown (HTTP 429 with `remainingMs` while cooling down) |
| POST | `/api/relay` | Body `{ "innerTxXdr", "feePayerSeed"?, "maxFee"? }` → submits a signed inner tx, wrapping it in a fee-bump when a fee payer seed is supplied; preserves inner signatures |

Input validation returns HTTP 400; missing configuration returns 503; upstream RPC/token failures return 502. Tests: 27/27 passing in `server/test/` (mock clients; no live network needed).

---

## Verification evidence (2026-12-29)

| Check | Result | Evidence |
| --- | --- | --- |
| Contract host tests | 47/47 passed | Recorded in `STATE.json`, `PROGRESS.md`, `ROADMAP.md`; wasm 27,596 bytes sha256 `99ca93a3...` matches on-chain bytecode |
| SDK unit tests | 115/115 passed (3 files) | Re-run 2026-12-29: `npm test` |
| Server unit tests | 27/27 passed (2 files) | Re-run 2026-12-29: `npm test` |
| Typecheck | Clean across sdk/server/app | Re-run 2026-12-29: `npm run typecheck` |
| App production build | Passed, 678 modules | Re-run 2026-12-29: `npm run build` |
| On-chain smoke | 9 confirmed txs + 4 rejected simulations | `deployments/smoke-result.json`, run 2026-12-29T00:59:02Z |
| End-to-end demo | 9/9 beats, 17 confirmed txs, 7 rejected simulations | `deployments/e2e-result.json`, run 2026-12-29T15:58:13Z (policies #19/#20/#21, plan #14, subscription #14) |
| Browser flow verification | Owner dashboard, Allowance, Checkout, Subscriptions, Activity verified against testnet in Chrome | Transaction hashes and rejection codes recorded in `PROGRESS.md` (2026-12-29 14:34Z) |
| CI workflow | File written with 4 jobs (contracts, sdk, server, app) | `.github/workflows/ci.yml`; first GitHub Actions run and YAML validation not yet verified |
| Judge Mode cold seed | Reset + idempotent resume verified; cold seed recorded at 61 s and 90 s before pipelining | Pipelined cold seed under 60 s is still pending re-verification (`ROADMAP.md` P4-T5 PARTIAL) |

Example confirmed transactions from the recorded runs (all on Stellar Testnet; new interactive runs produce new hashes):

- Allowed spend `5abdd8879c34303c8f0ce25a3e22b40d6c547b321dbd367bce7ced0f25901486` (e2e beat 2)
- Pause policy `8f416d932b5d2dcf93215976e891061d3db87ee4362c9b4727b5d5b2d1bc3726`; resume `d7a273bc99d9adaf2c9182e50aacc99c2e74b4746586bbb86b65d2ef6ca73c0a` (e2e beat 5)
- Create plan `8d0fb9d696534220fd08245d7b917aea1f6ec08de9147fc198025f8d71bfce78`; subscribe `55875e2d6a14ff0c346764c8a7a6dc21ca2581a56b2b9c2f82fdfb8199a01c99`; charge `d8e52f1c24deda0832d5588156a4fdab06adda03f7930d2bb805b8459358ebbd` (e2e beat 6)
- Revoke policy `5c04503aa10c5b335664064f59a3e1d51f55d0fdb243c3c25b44dc769878640f` (e2e beat 8)
- Smoke `create_policy` `336ae6a60a39cbabaaf712a69f5708e926343242a60946e5fadf358ded003b96`, `spend_allowed` `22176fd24a4a12e1cd3b61960ac869bd9efce093d4cff30caab20216135c32ff`, `charge` `c1f9edeffe968e1d0ea30df3cf7bfdf46539eeb939fb49d64c909c25b2e710ff`

---

## Limitations and current gaps

- **Testnet only.** No mainnet deployment, no audit, no real-money use. TUSD is a demo token with an open faucet.
- **Embedded demo signer.** Keys are generated in the browser and stored in `localStorage` (`guardrail.demo.v1`) for the demo only. There is no Freighter/Wallet Kit adapter or passkey signer yet (roadmap).
- **Backend not wired into the app.** The app reads/writes Soroban RPC directly. The Fastify API is tested independently and is not required for the UI.
- **Friendbot rate limits.** Cold Judge Mode setup depends on Stellar Testnet Friendbot; if it rate-limits, wait a few seconds and click again. An existing session resumes instead of re-creating accounts.
- **Cold seed <60 s not yet re-verified** after pipelining (previous measured runs were 61 s and 90 s).
- **No hosted live URL yet.** Run locally with the Quick start above; publishing the app is tracked as P6-T4.
- **No demo video recording yet.** The script and checklist are in [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md); the video still needs to be recorded and uploaded.
- **Missing helper scripts.** `npm run deploy` and `npm run verify` point at `scripts/deploy.mjs` and `scripts/verify.mjs`, which do not exist in this repository yet (P8-T1).
- **CI first run not verified.** The 4-job workflow exists at `.github/workflows/ci.yml`; YAML validity and a green GitHub Actions run have not been confirmed here.
- **UI scope limits.** No in-app admin contract pause control (`set_paused` is admin-only on-chain), no UI to edit/deactivate an existing plan (`update_plan` exists in contract/SDK), no explicit withdraw label (icon-only button with confirmation), and the About page link is in the desktop sidebar (mobile can open `#/about` directly).
- **Reset demo is local only.** It clears browser keys and session history; on-chain policies remain on testnet but become orphaned.
- **Live data polling.** Chain state refreshes every 20 s while the tab is visible and on signer changes; use **Refresh chain state** on Policies for an immediate refresh.

## License

MIT — see [LICENSE](LICENSE).
