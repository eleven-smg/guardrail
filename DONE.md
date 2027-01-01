# Guardrail — Done (v1.0.0)

Date: 2026-12-29, audited and re-verified 2026-12-31; DoraHacks submission completed, P4-T5 cold-seed acceptance passed and fresh-clone verification recorded 2027-01-01 (Stellar Hacks: Full Orbit). Everything below was executed and observed on Stellar **testnet**; nothing is simulated or invented. CI workflow fix was pushed and verified with a successful GitHub Actions run; see the CI evidence below.

## Live links

- **Live app (GitHub Pages):** https://glorybuilds.github.io/guardrail/ — verified HTTP 200, seeded end-to-end by the demo recorder on 2026-12-29.
- **Source repo:** https://github.com/eleven-smg/guardrail (branch `orbit/guardrail-v1`, latest commit `2c82ec4`, tag `v1.0.0`)
- **DoraHacks BUIDL (submitted, verified):** https://dorahacks.io/buidl/57891 — BUIDL id `57891`, application id `63648` in Stellar Hacks: Full Orbit (hackathon 2507, Default Track 4848), verified anonymously with status 4; proof and screenshot in `docs/submission/dorahacks-submission.json` and `docs/submission/dorahacks-buidl-57891.png`
- **Demo video:** [`demo-video.mp4`](demo-video.mp4) (repo root; 104.6 s, 1920×1080, 30 fps, H.264 + AAC, 11 narrated scenes, Windows SAPI Zira voice)
- **Feature guide:** [`docs/FEATURE-GUIDE.md`](docs/FEATURE-GUIDE.md)
- **Guided tour:** [`docs/tour/onboarding.html`](docs/tour/onboarding.html) (offline, 9 real screenshots, arrow-key navigation; slide 9 callout verified pointing at active-signer box)
- **Demo script:** [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md)
- **Submission text:** [`SUBMISSION.md`](SUBMISSION.md)

## On-chain deployments (Stellar testnet)

| Contract | ID | Deploy tx | Notes |
| --- | --- | --- | --- |
| Guardrail | `CBXDUQIFG7MUQ3B7ZKI7WEHHYKNAH7DPE5XDOMHJIAS5SV4W5N5LPIBL` | `983f456b47a4b9eb2644d6f03b52d3fcd9acee93cd015c9c251ea7d483e5eed3` | wasm sha256 `99ca93a3d1add907756abf9dcc24f96b46c4dc4d7e947b8549289c7ec90fdff2`, 27,596 bytes, `version() = "guardrail-1.0.0"` |
| Test USDC (TUSD) | `CBHJCT32QTBFTCW7MMUV4UYRHFYYWCFRVTXPGR3FFY6X2W3SGFMJOGYQ` | `7fa73471b06d20e91319ec76a67d798614477024160ccfc04ce4feb495a7f158` | 7 decimals, faucet 10,000 TUSD (60 s cooldown) |

## Verified evidence

- **Contract host tests:** 47/47 (`cargo test -p guardrail --target x86_64-pc-windows-gnu --lib`, re-run 2026-12-31); local `stellar contract build` reproduces the 27,596-byte release wasm sha256 `99ca93a3…` matching on-chain bytecode.
- **SDK tests:** 115/115 (3 files, vitest, re-run 2026-12-31); typecheck clean.
- **Server tests:** 27/27 (2 files, vitest, re-run 2026-12-31 on isolated re-run; one combined run hit a 5 s `/api/health` timeout under parallel load); typecheck clean; fee-bump relayer preserves inner signatures.
- **App:** `tsc --noEmit` clean; `vite build` 678 modules, re-run 2026-12-31 (same bundle hash as live Pages).
- **Smoke (`scripts/smoke.mjs`, `deployments/smoke-result.json`):** 9 real SUCCESS txs + 4 rejected simulations (#11 OverPerTxCap, #13 MerchantNotAllowed, #23 ContractPaused, #19 NotDue).
- **End-to-end (`scripts/e2e-demo.mjs`, `deployments/e2e-result.json`, executed 2026-12-29T15:58:13Z):** 9/9 beats passed, **17 confirmed txs**, **7 rejected simulations** (#11, #13, #8 PolicyPaused, #19 NotDue, #18 SubscriptionPaused, #17 SubscriptionInactive, #9 PolicyRevoked). Policies #19/#20/#21, plan #14, subscription #14. Key txs:
  - create policy weekly `7d894715a575c4d10f4e92788676a2fc6a6401ce4b2c7148979bf5cb0e0eeb65`
  - fund vault `0e57a0e5b62c462d952ced1368ce7d7c87750ad20d154317561d0a0beb801faa`
  - allowed spend `5abdd8879c34303c8f0ce25a3e22b40d6c547b321dbd367bce7ced0f25901486`
  - publish plan `8d0fb9d696534220fd08245d7b917aea1f6ec08de9147fc198025f8d71bfce78`
  - subscribe `55875e2d6a14ff0c346764c8a7a6dc21ca2581a56b2b9c2f82fdfb8199a01c99`
  - charge `d8e52f1c24deda0832d5588156a4fdab06adda03f7930d2bb805b8459358ebbd`
  - pause policy `8f416d932b5d2dcf93215976e891061d3db87ee4362c9b4727b5d5b2d1bc3726`
  - revoke + refund `5c04503aa10c5b335664064f59a3e1d51f55d0fdb243c3c25b44dc769878640f`
- **Browser-verified flows (P4-T2..T4, real testnet txs):** pause/resume, create/edit/top-up/withdraw/revoke, allowed spend, over-cap #11, non-allowlisted #13, plan publish/subscribe, charge/NotDue #19, subscription pause/resume/cancel, Activity log with explorer links.
- **One-command verification (`node scripts/verify.mjs`), re-run 2026-12-31:** `--offline` PASS 7 / FAIL 0 / WARN 0 / SKIP 6 (21.0 s); live PASS 13 / FAIL 0 / WARN 0 / SKIP 0 (31.0 s; RPC healthy ledger 6538012, `version()` = `guardrail-1.0.0`, `stats()` policies 37 / plans 28 / subscriptions 24 / 25 TUSD volume, token decimals 7, 3/3 recorded e2e txs SUCCESS, wasm sha256 match, hosted app URL HTTP 200).
- **Deploy reproducibility (`node scripts/deploy.mjs --dry-run`, re-run 2026-12-31):** validates 27,596-byte wasm sha256 `99ca93a3…` matches recorded deployment, repo-local `.stellar` identities, prints exact commands; no files changed. `--execute` gated by `STELLAR_DEPLOY_OK=1` (not run — existing deploy reused).
- **CI GitHub Actions:** GitHub Actions run [#53058156112](https://github.com/eleven-smg/guardrail/actions/runs/53058156112) passed all 4 jobs on commit `94bc514`. Earlier runs `4d49d6c`, `a21821c`, `fc83d9c` passed sdk/server/app and failed only contracts at **Build release wasm** (soroban-sdk 30.1 requires Stellar CLI v30). The workflow fix installed Stellar CLI 30.1.0, builds via `npm run build:wasm` (`stellar contract build`), and was pushed with this docs update.
- **Cold-seed acceptance (P4-T5, 2027-01-01):** two consecutive cold-browser runs (headless Chrome, fresh context, 0 localStorage keys) against the live GitHub Pages app https://glorybuilds.github.io/guardrail/ reached `seededAt` in **47.33 s** and **48.97 s** from clicking Launch Judge Mode (dashboard loaded at 51.1 s and 52.05 s) — both under the **< 60 s** target. Each run: 8/8 steps, 10 confirmed testnet txs (policies #47–#49 / #50–#52, plans #35–#36 / #37–#38, subscriptions #31–#32 / #33–#34), 11 activity entries, 0 page errors; reload idempotent (same `seededAt`, no Launch button, 650/706 ms); Reset demo from About page returned to landing `#/` with Launch Judge Mode visible and demo state cleared. Evidence: `deployments/cold-seed-result.json` (runs + previous 92.27 s run history), `deployments/cold-seed-dashboard.png`.
- **Demo video:** recorded with the demo-video skill against https://glorybuilds.github.io/guardrail/ — 9 steps covering landing, Judge Mode seed, policies dashboard, allowance, checkout, subscriptions, activity, about/reset, signer switching; verified with ffprobe (h264 1920x1080, aac, 104.588 s) and frame inspection (captions + red box/arrow on the correct controls).
- **Fresh-clone verification (2027-01-01):** fresh clone of commit `2c82ec4` in `%TEMP%\opencode\guardrail-cleanclone`: `npm install`, contract host tests **47/47**, SDK tests **115/115**, server tests **27/27**, app typecheck and production build **678 modules** — all passed. P8-T1 clean-clone residual resolved.

## Task status (23/23 done)

All P0–P3, P4-T1..T5, P5-T1..T2, P6-T1, P6-T2..T4, P7-T1 and P8-T1..T2 are DONE with evidence above. P6-T2 CI workflow was pushed at commit `e375937` with Stellar CLI 30.1.0 fix and verified with a successful GitHub Actions run (#53058156112); prior runs on GitHub Actions failed only at the contracts wasm build. P4-T5 cold-seed acceptance passed 2027-01-01 (below). DoraHacks BUIDL 57891 was submitted and verified on 2027-01-01.

**P4-T5 (DONE 2027-01-01):** Judge Mode one-click seed works on a cold browser and creates 4 wallets, 3 policies, 2 plans, 2 subscriptions (10 confirmed txs, 11 activity entries, 0 page errors), reload is idempotent (same `seededAt`, no re-seed, no launch button), and Reset demo returns to landing and clears demo state. The original 2026-12-29 run under parallel load measured 92.27 s (kept in `deployments/cold-seed-result.json` as `previousRun`); after the seed pipelining rework, two consecutive cold-browser acceptance runs on the live GitHub Pages app on 2027-01-01 reached `seededAt` in **47.33 s** and **48.97 s** from click (dashboard 51.1 s / 52.05 s), both under the **< 60 s** target. Landing copy now says "about 50 seconds", matching measurement.

**DoraHacks submission (DONE, verified and updated 2027-01-01):** BUIDL `Guardrail` created as id **57891** under owner 362389 (`eleven-smg`) with live URL https://glorybuilds.github.io/guardrail/, repo https://github.com/eleven-smg/guardrail, demo video https://cdn.jsdelivr.net/gh/eleven-smg/guardrail@55d17a8/demo-video.mp4 (jsDelivr of repo `demo-video.mp4`, HTTP 200 `video/mp4`, 4,804,619 bytes), contract explorer link and README link. Published to Stellar Hacks: Full Orbit (hackathon 2507) as application id **63648**, track 4848 (Default Track), submit time 2027-01-01T13:08:51Z. Live description replaced on 2027-01-01 via signed-in Chrome same-origin `PATCH /api/v1/hub/buidls/57891` (HTTP 200, live `updated_at` `2027-01-02T00:42:38`): 4 paragraphs, 2,683 characters, headings **The opportunity**, **What this addresses**, **Production readiness**, no old headings, current tests/build/contract facts and fresh-clone result; anonymous `GET` re-check HTTP 200 confirms the same. Anonymous re-checks after submission: `GET /api/v1/hub/buidls?owner=362389` HTTP 200 lists Guardrail (count 6); `GET /api/v1/hub/hackathons/2507/buidls?search=Guardrail` HTTP 200 includes application 63648 with status **4** and track 4848; `GET /api/v1/hub/buidls/57891` HTTP 200 returns the three URLs above; public page https://dorahacks.io/buidl/57891 HTTP 200, title `Guardrail | Buidls | DoraHacks`, refreshed screenshot at `docs/submission/dorahacks-buidl-57891.png`. Proof: `docs/submission/dorahacks-submission.json`. (One private contact field was required by the DoraHacks API; the owner's existing DoraHacks profile contact was used.)

**Last updated:** 2027-01-01T16:45:00Z UTC