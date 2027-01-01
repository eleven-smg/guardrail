# Changelog

All notable changes to Guardrail are documented in this file.

## [1.0.0] — 2026-12-29

First public release: Stellar Hacks: Full Orbit submission. Deployed to Stellar Testnet, browser-verified, and documented.

### Contracts (Soroban, Rust)

- **Policy engine** (`contracts/guardrail/src/policy.rs`): `create_policy`, `update_policy`, `pause_policy`, `resume_policy`, `revoke_policy` (terminal, refunds remaining vault to owner), `fund_policy`, `withdraw`, `spend`, `can_spend`, `policy_status`, `get_policy`, `list_policies`, `list_subject_policies`.
- **Per-policy vault model**: funds are held by the contract per policy; remaining allowance is explicit on-chain state; no `transfer_from` approval dance.
- **Single validation path** (`validate` / `apply_spend`): contract pause → revoked → policy pause → expiry → positive amount → per-tx cap → merchant allowlist → period cap with automatic rollover → vault balance. Shared by `spend` and subscription `charge`.
- **Subscription module** (`contracts/guardrail/src/subscription.rs`): `create_plan`, `update_plan`, `subscribe`, `charge`, `pause_subscription`, `resume_subscription`, `cancel_subscription`, `is_due`, `get_plan`, `get_subscription`, `list_plans`, `list_subscriptions`, `list_plan_subs`. One active subscription per (policy, plan); charge uses current plan price so price hikes above policy caps revert; billing cadence enforced with `NotDue`.
- **Admin kill-switch**: `set_paused(admin, bool)` blocks spends and charges but never withdrawals, revokes or cancels; `admin()`, `version()` (`guardrail-1.0.0`), `stats()`.
- **24 typed error codes** (`errors.rs`), stable numbering, mirrored in SDK and UI.
- **Contract events** for policy lifecycle, funding, spends, withdrawals, revokes, plan/subscription lifecycle and charges.
- **TUSD test token** (`contracts/dusdc/`): SEP-41 asset with `faucet(to)` (10,000 TUSD, 60 s per-address cooldown), 7 decimals.
- **47 host tests** in `contracts/guardrail/src/test.rs` covering caps, allowlist, expiry, pause/resume, revoke + refund, period rollover, isolation between policies, authorization, subscription charge flow, pause/cancel, NotDue, price hike rejection, token mismatch, stats and listings.
- **Release build**: `wasm32v1-none`, `guardrail.wasm` 27,596 bytes, sha256 `99ca93a3d1add907756abf9dcc24f96b46c4dc4d7e947b8549289c7ec90fdff2`; deployed bytecode verified byte-for-byte against a fresh build of HEAD.

### Deployments

- Guardrail deployed to Stellar Testnet at `CBXDUQIFG7MUQ3B7ZKI7WEHHYKNAH7DPE5XDOMHJIAS5SV4W5N5LPIBL` (deploy tx `983f456b47a4b9eb2644d6f03b52d3fcd9acee93cd015c9c251ea7d483e5eed3`, 2026-12-27; `version()` = `guardrail-1.0.0`).
- Test USDC (TUSD) at `CBHJCT32QTBFTCW7MMUV4UYRHFYYWCFRVTXPGR3FFY6X2W3SGFMJOGYQ` (deploy tx `7fa73471b06d20e91319ec76a67d798614477024160ccfc04ce4feb495a7f158`, 2026-12-22).
- `deployments/testnet.json` and `app/src/deployments.json` reconciled to the canonical contract IDs and wasm hash.
- Real on-chain smoke run recorded in `deployments/smoke-result.json`: 9 confirmed txs (create/fund policy, allowed spend, admin pause, withdraw while paused, unpause, create plan, subscribe, charge) + 4 rejected simulations (`OverPerTxCap #11`, `MerchantNotAllowed #13`, `ContractPaused #23`, `NotDue #19`).

### SDK (`@guardrail/sdk`)

- `GuardrailClient` with prepare → sign → submit flow, sequence-safe source account caching (returns a fresh `Account` copy per read/prepare and invalidates the cache on submit), read helpers, and typed wrappers for every contract method.
- `TokenClient` for SEP-41 TUSD (balance, decimals, symbol, faucet, transfer, signAndSend).
- `scval` codec, amount formatting/parsing (`toStroops`, `formatMoney`, `formatPeriod`, `formatRelative`, `formatTime`, `formatDate`, `shortAddr`), constants (`PERIOD`, `TESTNET`, decimals).
- **Error handling**: `CONTRACT_ERRORS` (24 codes) and `TOKEN_ERRORS` (6 codes) with names, messages and hints; `ContractRejection` with error namespace and remap of colliding token codes (3/4) for `fund_policy`, `spend`, `withdraw`, `revoke_policy`; `parseErrorCode` and `explainError` fallbacks for auth/RPC/account errors.
- **115 vitest tests** across 3 files.

### Backend (`server/`, optional and additive)

- Fastify 5 REST API: `GET /api/health`, `/api/stats`, `/api/policies`, `/api/plans`, `/api/subscriptions`, `/api/activity` (contract events via Soroban RPC `getEvents`, with input validation).
- **Faucet** (`POST /api/faucet`): validates G address, returns prepared faucet XDR for client signing, 60 s per-address cooldown, no fake hashes.
- **Fee-bump relayer** (`POST /api/relay`): accepts a signed inner transaction, optionally wraps in a fee-bump signed by a configured fee payer, preserves inner signatures (`addDecoratedSignature`) and submits with no mock fallback.
- **27 vitest tests** (`api.test.ts`, `indexer.test.ts`) covering routes, validation, cooldown, relayer signature preservation and event decoding.

### App (`app/`, React 19 + Vite 8 + Tailwind 4)

- **Static SPA** that talks directly to Soroban RPC (no backend dependency); hash routing (`#/dashboard`, `#/allowance`, `#/checkout`, `#/subscriptions`, `#/activity`, `#/about`); auto-refresh every 20 s and after writes.
- **Embedded ed25519 signer** with four actors (Ada/parent, Maya/teen, DemoShop/merchant, Scout/AI agent), keys stored in `localStorage` (`guardrail.demo.v1`), identity switcher with copyable address, signer hints where actions must be signed by a specific actor.
- **Judge Mode**: one-click seed (4 identities → Friendbot → TUSD mint → 3 policies → $85 vault funding → 2 plans → 2 subscriptions → dashboard), idempotent resume, pipelined policy creation/vault funding, sequential subscriptions to avoid shared-counter collisions, reset cancels in-flight seed; 8-step progress UI.
- **Owner Dashboard**: summary stats, policy cards with spend progress, Top up (presets $10/$25/$50/$100), Withdraw all (confirm), Pause/Resume, Edit rules, Revoke & refund (confirm), New policy modal with caps/period/expiry/allowlist/initial funding, Blocked attempts list (last 4), On-chain proof list (last 6) with explorer links.
- **Allowance view**: remaining budget ring, vault/per-purchase/spent stats, allowlist and expiry chips, additional policies, recent purchases, "what you can do" summary.
- **Checkout**: pay as Maya or Scout, 4 merchant tiles with allowlist indicators, amount presets ($2/$5/$8/$15/$25/$60), policy selector, **Check against the contract** (simulation-only via `can_spend` + `policy_status`, falling back to a real `spend` simulation for the exact error code), **Pay** (real tx), verdict panel with error code/name/hint, Quick attacks (over cap $75, Corner Store, $999), paying-as info card.
- **Subscriptions**: merchant plans list with subscriber counts, publish-plan modal, subscribe modal filtered to eligible policies (per-tx cap ≥ plan price), subscriptions list (due now / active / paused / cancelled, charge count, total collected), Charge now (merchant-signed, also usable when not due to surface `NotDue`), pause/resume, cancel (confirm), recent charges, safety explainer.
- **Activity**: session summary cards (confirmed, rejected, live chain volume, live policy/subscription totals), filters (All / Confirmed / Rejected / Purchases / Subscriptions), rows with kind chips, simulation chips, error codes, tx links, relative time; 200-entry session cap.
- **About**: contract IDs with explorer links and copy, network + deployed date + version, session actors with balances and account links, Reset demo / clear browser keys (confirm), enforcement explainer, full 24-code error table, roadmap card.
- **UI system**: toasts (4 max, 7 s errors / 4.5 s success/info, tx links), modals (Escape/backdrop close), confirm dialog provider, copy buttons, progress bars/rings, empty states, responsive sidebar/mobile bottom nav.
- Verified in a real browser on Stellar testnet: pause/resume/create/edit/top-up/withdraw/revoke, allowed 8 TUSD spend, over-cap `#11` rejection, non-allowlisted `#13` rejection, subscription charge / `NotDue #19` / pause / resume / cancel, plan publish + subscribe, Activity page (25 confirmed txs, 9 rejected simulations, 16.00 TUSD volume, 6 policies / 5 subscriptions), Judge Mode seed, resume and Reset demo.
- Typecheck clean; `vite build` produces 678 modules.

### Scripts and tooling

- `scripts/smoke.mjs`: runnable ESM smoke test using repo-local `.stellar` identities via Stellar CLI (secrets never printed), asserts final on-chain state, writes `deployments/smoke-result.json`.
- `scripts/e2e-demo.mjs`: self-contained end-to-end run with fresh ephemeral identities (Friendbot + TUSD faucet), 9 beats, 17 confirmed txs + 7 rejected simulations, writes `deployments/e2e-result.json`; refuses non-testnet passphrase/network.
- Root npm scripts: `dev`, `dev:server`, `build`, `preview`, `test`, `typecheck`, `test:contracts`, `build:wasm`, `deploy`, `smoke`, `e2e`, `verify`.
- `scripts/deploy.mjs` (`npm run deploy`): reproducible testnet deploy from repo-local `.stellar` identities; default `--dry-run` validates wasm (27,596 bytes, sha256 `99ca93a3…`) and the `deployer` identity and prints the exact Stellar CLI command without changing files; `--execute` requires `STELLAR_DEPLOY_OK=1`, backs up and updates `deployments/testnet.json`, and runs a read-only `version()` check. Dry run verified 2026-12-29.
- `scripts/verify.mjs` (`npm run verify`): read-only judge verification with `--offline` mode; checks runtime, deployment metadata and tx hashes, smoke/e2e result files, app `deployments.json` consistency, wasm sha256, and (live) RPC health, `version()`, `stats()`, token decimals, recorded e2e tx status and hosted app URL. Verified 2026-12-31: `--offline` PASS 7 / FAIL 0 / WARN 0 / SKIP 6 (21.0 s); live PASS 13 / FAIL 0 / WARN 0 / SKIP 0 (31.0 s; ledger 6538012, version `guardrail-1.0.0`, stats 37/28/24, token decimals 7, 3/3 e2e txs SUCCESS, app URL HTTP 200).
- GitHub Actions: `.github/workflows/ci.yml` with 4 jobs (contracts test + wasm build via Stellar CLI, sdk, server, app) and `.github/workflows/contracts.yml` for contract-path changes; both install Stellar CLI 30.1.0 for the wasm build.

### Fixes and hardening (since initial scaffold)

- Fixed missing `PlanSubs` index push in `subscription.rs` (`list_plan_subs` returned empty) and corrected three test setups that contradicted contract semantics.
- Restored the `ContractPaused` assertion for spend-while-paused that had been dropped from a test.
- Fixed cold-seed `tx_bad_seq`: `GuardrailClient.sourceAccount` now returns a fresh `Account` copy so a read followed by a prepare cannot double-increment the cached sequence; `submit` invalidates the cached sequence in `finally`.
- Seed reworked to pipeline parent policy creation with kid-funded vaults and to run subscription creation sequentially (two concurrent `subscribe` txs touching the shared subscription counter trapped one invocation).
- Reset demo now abandons any in-flight seed (`runToken`), clears progress listeners, chain cache and local store.
- Fixed smoke script secrets handling and result recording; rejected steps are simulation-only and stored with raw HostError + mapped code.
- Relayer preserves inner transaction signatures when building fee-bump transactions (`TransactionBuilder.cloneFrom` drops them).
- SDK separates Guardrail and TUSD error namespaces so token failures inside `fund_policy`/`spend`/`withdraw`/`revoke_policy` are not misread as Guardrail errors.
- E2E read-only simulations use a funded admin source account (`readSource`).

### UX hardening, docs audit and CI fix (2026-12-31)

- **Dashboard faucet:** **Get test USDC** button mints 10,000 TUSD to the active signer (60 s per-address cooldown), records a `faucet` activity entry, and surfaces errors as toasts.
- **Mobile navigation:** bottom nav includes **About** (and the shortened **Subs** label) so every view is reachable on mobile.
- **Plan controls:** Subscriptions has a merchant-signed **Pause/Activate** toggle per plan; Subscribe is disabled on paused plans.
- **Checkout:** stale contract verdict resets when spender, policy, merchant or amount changes; human-readable contract/network error messages; per-action busy guards.
- **Edit policy:** the **Spender** dropdown is disabled and explained (the subject is fixed at creation).
- **Landing:** the `v1.0.0` link opens the GitHub repo (hidden below the `sm` breakpoint).
- **CI fix:** `.github/workflows/ci.yml` and `.github/workflows/contracts.yml` install Stellar CLI 30.1.0 and build via `npm run build:wasm` (`stellar contract build`); `package.json` `build:wasm` updated accordingly. Prior GitHub Actions runs (`fc83d9c`, `a21821c`, `4d49d6c`) passed sdk/server/app and failed only the contracts wasm build.
- **Docs/trackers audited against shipped code and 2026-12-31 evidence:** README, SUBMISSION, FEATURE-GUIDE, DEMO_SCRIPT, DONE, ROADMAP, QUEUE, STATE, PROGRESS. DoraHacks upload is marked unverified, not claimed.
- **Verification re-run 2026-12-31:** contract 47/47, SDK 115/115, server 27/27, typecheck clean, `vite build` 678 modules; `verify --offline` PASS 7 / FAIL 0 / WARN 0 / SKIP 6 (21.0 s); live `verify` PASS 13 / FAIL 0 / WARN 0 / SKIP 0 (31.0 s, ledger 6538012, stats 37/28/24, 25 TUSD volume, app HTTP 200); `deploy --dry-run` matches 27,596-byte wasm sha256 `99ca93a3…`; local `stellar contract build` reproduces it.

### Documentation

- `README.md`: pitch, live links, contract IDs, proof tables (E2E, smoke, browser-verified), architecture diagram, features, 5-minute Judge Mode walkthrough, local run instructions, error codes, security and production readiness, repo layout, tests/CI, roadmap, license.
- `SUBMISSION.md`: DoraHacks submission text (tagline, track, description, how it works, what is on-chain, contract IDs and tx hashes, links, tech stack, verification, production readiness).
- `docs/FEATURE-GUIDE.md`: full verified feature inventory by area with click paths, defaults/limits, and an honest dead/unverified control list.
- `DEMO_SCRIPT.md`: shot-by-shot under-3-minute narration script with timestamps, clicks, captions and expected on-chain results.
- `docs/tour/onboarding.html`: self-contained offline guided tour (no network, no side effects) and `demo-video.mp4`: recorded walkthrough video.
- Hosted app live at `https://glorybuilds.github.io/guardrail/` (verified HTTP 200 on 2026-12-29).
- `CHANGELOG.md`: this file.

### Known issues / not yet done in 1.0.0

- Judge Mode cold-seed `<60 s` is **not met** (in 1.0.0; resolved in 1.0.2 below): `deployments/cold-seed-result.json` measured **92.27 s** end-to-end (85.2 s click to `seededAt`) under parallel load on 2026-12-29; a single 2026-12-31 spot check reached `seededAt` in 57.3 s (local preview, headless Chrome) but is not a full repeated acceptance run (`ROADMAP.md` P4-T5 PARTIAL). Idempotent resume and Reset demo are verified.
- CI workflows have run on GitHub Actions: runs on `fc83d9c`, `a21821c` and `4d49d6c` passed sdk/server/app and failed the contracts wasm build (`soroban-sdk 30.1` requires Stellar CLI v30 for wasm targets). The workflow fix installs Stellar CLI 30.1.0 and builds via `stellar contract build`; see the latest Actions run for the result.
- Remaining UI gaps: edit-policy Spender dropdown is disabled (contract `update_policy` cannot change subject); no UI to edit a plan's name/price/period (`update_plan` exists in contract + SDK; Pause/Activate toggles `active`); no UI for admin `set_paused`; only DemoShop is a signable merchant.
- Server REST API is not consumed by the hosted app (`VITE_API_URL` loaded but unused).
- Embedded `localStorage` signer only; no Freighter/Wallet Kit or passkey support yet. Contracts are unaudited and testnet-only; TUSD is not real USDC.
- ~~DoraHacks BUIDL/video upload has not been verified from this workspace~~ — **done 2027-01-01**: BUIDL 57891 (https://dorahacks.io/buidl/57891), application 63648 in Stellar Hacks: Full Orbit, status 4, with live URL, repo URL and demo video link; proof in `docs/submission/dorahacks-submission.json`.

## [1.0.1] — 2027-01-01

### Submission / release evidence

- DoraHacks BUIDL **Guardrail** created and submitted to Stellar Hacks: Full Orbit: BUIDL id **57891** (https://dorahacks.io/buidl/57891), application id **63648**, track 4848 (Default Track), submit time 2027-01-01T13:08:51Z, status **4** verified anonymously via `GET /api/v1/hub/buidls?owner=362389`, `GET /api/v1/hub/hackathons/2507/buidls?search=Guardrail` and `GET /api/v1/hub/buidls/57891`.
- BUIDL links: live app https://glorybuilds.github.io/guardrail/, repo https://github.com/eleven-smg/guardrail, demo video https://cdn.jsdelivr.net/gh/eleven-smg/guardrail@55d17a8/demo-video.mp4 (HTTP 200 `video/mp4`), Stellar Expert contract page, README.
- Proof: `docs/submission/dorahacks-submission.json`; BUIDL page screenshot `docs/submission/dorahacks-buidl-57891.png`; public page https://dorahacks.io/buidl/57891 HTTP 200.
- Docs reconciled: DONE.md, README.md, SUBMISSION.md, DEMO_SCRIPT.md, ROADMAP.md, PROGRESS.md, STATE.json.
- Remaining known gap: clean-clone cold verification from a brand-new clone not recorded (P8-T1 residual). Judge Mode cold-seed `<60 s` is now verified (see [1.0.2]). CI green at run #53058156112 on commit `94bc514`.

## [1.0.2] — 2027-01-01

### Judge Mode cold-seed acceptance PASSED

- Two consecutive cold-browser acceptance runs (headless Chrome, fresh context, 0 localStorage keys) against the live GitHub Pages app https://glorybuilds.github.io/guardrail/ reached `seededAt` in **47.33 s** (start 13:13:06.600Z) and **48.97 s** (start 13:15:04.816Z) from clicking Launch Judge Mode; dashboard loaded at 51.1 s and 52.05 s — both under the `<60 s` target. 8/8 steps, 10 confirmed txs each (policies #47–#49 / #50–#52, plans #35–#36 / #37–#38, subs #31–#32 / #33–#34), 11 activity entries, 0 page errors; reload idempotent (same `seededAt`, no launch button); Reset demo from About returned to landing `#/` with Launch Judge Mode visible and demo state cleared.
- Evidence: `deployments/cold-seed-result.json` (both runs + previous 2026-12-29 92.27 s run kept as `previousRun`), `deployments/cold-seed-dashboard.png`; updated QUEUE (P4-T5 done → 23/23), STATE, DONE.md, ROADMAP.md, README.md, SUBMISSION.md, docs/FEATURE-GUIDE.md, MAP.md.
