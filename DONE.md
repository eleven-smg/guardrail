# Guardrail — Done (v1.0.0)

Date: 2026-12-29 (Stellar Hacks: Full Orbit). Everything below was executed and observed on Stellar **testnet**; nothing is simulated or invented. Remaining gap: **P4-T5 cold-seed < 60 s** (measured 92.3 s under parallel load; idempotent resume + reset verified) — see bottom.

## Live links
- **Live app (GitHub Pages):** https://glorybuilds.github.io/guardrail/ — verified HTTP 200 and seeded end-to-end by the demo recorder on 2026-12-29.
- **Source repo:** https://github.com/eleven-smg/guardrail (branch `orbit/guardrail-v1`)
- **Demo video:** [`demo-video.mp4`](demo-video.mp4) — 104.6 s, 1920x1080, 30 fps, H.264 + AAC, 11 narrated scenes (Windows SAPI Zira), recorded from the live app; frames in `.demo-video-work/frames/` (gitignored).
- **Feature guide:** [`docs/FEATURE-GUIDE.md`](docs/FEATURE-GUIDE.md)
- **Guided tour:** [`docs/tour/onboarding.html`](docs/tour/onboarding.html) (offline, 9 real screenshots, arrow-key navigation)
- **Demo script:** [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md)
- **Submission text:** [`SUBMISSION.md`](SUBMISSION.md)

## On-chain deployments (Stellar testnet)
| Contract | ID | Deploy tx | Notes |
| --- | --- | --- | --- |
| Guardrail | `CBXDUQIFG7MUQ3B7ZKI7WEHHYKNAH7DPE5XDOMHJIAS5SV4W5N5LPIBL` | `983f456b47a4b9eb2644d6f03b52d3fcd9acee93cd015c9c251ea7d483e5eed3` | wasm sha256 `99ca93a3d1add907756abf9dcc24f96b46c4dc4d7e947b8549289c7ec90fdff2`, 27,596 bytes, `version() = "guardrail-1.0.0"` |
| Test USDC (TUSD) | `CBHJCT32QTBFTCW7MMUV4UYRHFYYWCFRVTXPGR3FFY6X2W3SGFMJOGYQ` | `7fa73471b06d20e91319ec76a67d798614477024160ccfc04ce4feb495a7f158` | 7 decimals, faucet 10,000 TUSD (60 s cooldown) |

## Verified evidence
- **Contract host tests:** 47/47 (`cargo test -p guardrail --target x86_64-pc-windows-gnu --lib`); release wasm matches on-chain bytecode.
- **SDK tests:** 115/115 (3 files, vitest); typecheck clean.
- **Server tests:** 27/27 (2 files, vitest); typecheck clean; fee-bump relayer preserves inner signatures.
- **App:** `tsc --noEmit` clean; `vite build` 678 modules, built 2026-12-29 (`index-Dn5s1FN4.js`, 934.50 kB).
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
- **One-command verification (`node scripts/verify.mjs`):** PASS (13 checks live: RPC health, `version()`, `stats()`, token `decimals()`, recorded tx SUCCESS, wasm match, deployments consistency, live URL HTTP 200).
- **Deploy reproducibility (`node scripts/deploy.mjs --dry-run`):** validates wasm, repo-local `.stellar` identities, prints exact commands; `--execute` gated by `STELLAR_DEPLOY_OK=1` (not run — existing deploy reused).
- **CI:** `.github/workflows/ci.yml` with 4 jobs (contracts, sdk, server, app); YAML validated locally (`contracts, sdk, server, app`). Workflow not yet executed on GitHub because the active token has only pull access to `eleven-smg/guardrail`.
- **Demo video:** recorded with the demo-video skill against https://glorybuilds.github.io/guardrail/ — 9 steps covering landing, Judge Mode seed, policies dashboard, allowance, checkout, subscriptions, activity, about/reset, signer switching; verified with ffprobe (h264 1920x1080, aac, 104.588 s) and frame inspection (captions + red box/arrow on the correct controls).

## Task status (22/23 done)
All P0–P3, P4-T1..T4, P5-T1..T2, P6-T1..T4, P7-T1, P8-T1..T2 are DONE with evidence above.

**Remaining gap — P4-T5 (PARTIAL):** Judge Mode one-click seed works on a cold browser and creates 4 wallets, 3 policies, 2 plans, 2 subscriptions (10 confirmed txs, 11 activity entries, 0 page errors), reload is idempotent (same `seededAt`, no re-seed, no launch button), and Reset demo returns to landing and clears storage. Measured cold-seed time in `deployments/cold-seed-result.json` was **92.3 s** (85.2 s from click to `seededAt`) while three subagents and local builds were running — above the **< 60 s** acceptance target, so it is not marked done. A quiet-machine rerun is the remaining verification step.
