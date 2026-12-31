# Guardrail — Roadmap & Completion Audit

Status legend: **DONE** (real evidence exists), **PARTIAL** (code/artifact exists, verification incomplete), **NOT DONE**, **BROKEN**.

Last audited: 2026-12-31T20:45:00Z (docs, trackers, live app, verify, CI workflow fix)

| Phase | Task | Status | Artifact(s) | Verification evidence |
| --- | --- | --- | --- | --- |
| P0 | P0-T1 Bootstrap repo + planning files | DONE | MAP.md, QUEUE.json, STATE.json, PROGRESS.md, DECISIONS.md, BACKLOG.md, SUBMISSION.md | Repo initialized; trackers maintained through v1.0.0 and 2026-12-31 audit |
| P1 | P1-T1 Rust workspace + wasm build | DONE | contracts/guardrail, contracts/dusdc | `stellar contract build` succeeds for both crates; guardrail.wasm 27,596 bytes sha256 `99ca93a3d1add907756abf9dcc24f96b46c4dc4d7e947b8549289c7ec90fdff2` |
| P1 | P1-T2 Testnet deploy TUSD + guardrail | DONE | deployments/testnet.json | guardrail `CBXDUQIFG7MUQ3B7ZKI7WEHHYKNAH7DPE5XDOMHJIAS5SV4W5N5LPIBL` deploy tx `983f456b...`; TUSD `CBHJCT32QTBFTCW7MMUV4UYRHFYYWCFRVTXPGR3FFY6X2W3SGFMJOGYQ` deploy tx `7fa73471...`; `version()` = `guardrail-1.0.0` verified live 2026-12-31 |
| P2 | P2-T1 Policy module + tests | DONE | contracts/guardrail/src/policy.rs, errors.rs, storage.rs, test.rs | 47/47 host tests passed (re-run 2026-12-31) |
| P2 | P2-T2 Subscription module + tests | DONE | contracts/guardrail/src/subscription.rs | 47/47 host tests passed incl. NotDue, pause/cancel, price hike, token mismatch |
| P2 | P2-T3 Redeploy + on-chain smoke | DONE | scripts/smoke.mjs, deployments/smoke-result.json | 9 real SUCCESS txs + 4 rejected simulations (#11/#13/#23/#19) on testnet (recorded 2026-12-29) |
| P3 | P3-T1 TypeScript SDK | DONE | sdk/src/*, sdk/test/* | 115/115 vitest tests (re-run 2026-12-31); tsc clean; error namespace remap |
| P3 | P3-T2 Backend indexer + REST API | DONE | server/src/indexer.ts, index.ts, routes.ts | 27/27 server vitest tests (re-run 2026-12-31); GET /api/health covered |
| P3 | P3-T3 Backend faucet + relayer | DONE | server/src/faucet.ts, relayer.ts | 27/27 tests incl. signature-preserving fee-bump relayer |
| P4 | P4-T1 Frontend shell + signer + chain layer | DONE | app/src/App.tsx, lib/store.ts, lib/chain.ts, components/* | Typecheck clean; `vite build` 678 modules (re-run 2026-12-31); live testnet reads in browser |
| P4 | P4-T2 Owner dashboard | DONE | app/src/pages/Dashboard.tsx, components/PolicyCard.tsx, components/ui.tsx | Pause/resume/create/edit/top-up/withdraw/revoke + Get test USDC source verified; prior browser tx evidence in PROGRESS (2026-12-29) |
| P4 | P4-T3 Subject view + spend log | DONE | app/src/pages/Allowance.tsx, Activity.tsx | Remaining shown from chain; Stellar Expert testnet tx links verified in browser |
| P4 | P4-T4 Merchant checkout + subscriptions | DONE | app/src/pages/Checkout.tsx, Subscriptions.tsx | Allowed spend tx, over-cap #11 reject, non-allowlisted #13 reject, charge tx, NotDue #19 reject, pause/resume/cancel, plan publish+subscribe verified; plan Pause/Activate added in a21821c and source-verified 2026-12-31 |
| P4 | P4-T5 Judge Mode one-click seed | PARTIAL | app/src/lib/seed.ts, app/src/pages/Landing.tsx | Cold seed on live app verified (`deployments/cold-seed-result.json`, 2026-12-29): 10 confirmed txs, 11 activity entries, 0 page errors, idempotent reload, working Reset. Recorded time **92.27 s** (85.19 s click→seededAt) — target **<60 s** NOT MET per acceptance criteria. 2026-12-31 spot check: fresh-browser from local preview reached seededAt in 52.35 s with 8 steps completing; single run. Landing copy says "about 30 seconds" — target unmet. shots array in cold-seed-result.json removed (contamination).|
| P5 | P5-T1 End-to-end integration pass | DONE | scripts/e2e-demo.mjs, deployments/e2e-result.json | `node scripts/e2e-demo.mjs` passed 2026-12-29T15:58:13Z: 9/9 beats, 17 confirmed txs, 7 rejected simulations (#11/#13/#8/#19/#18/#17/#9); policies #19/#20/#21, plan #14, subscription #14 |
| P5 | P5-T2 Bug bash + UX hardening | DONE | app/src | Committed a21821c: Dashboard **Get test USDC** faucet (`kind:'faucet'`), per-policy busy states, edit-mode Spender disabled, plan Pause/Activate, Checkout stale-verdict reset + human-readable errors, mobile bottom nav includes About, Subscriptions short label "Subs". Source-verified 2026-12-31; typecheck/build clean. (New controls not separately browser-clicked in the 2026-12-31 docs pass.) |
| P6 | P6-T1 Contract test coverage expansion | DONE | contracts/guardrail/src/test.rs | 47/47 tests (>=30) re-run 2026-12-31; wasm 27,596 bytes sha256 `99ca93a3...` matches deployed bytecode |
| P6 | P6-T2 CI workflow | DONE | .github/workflows/ci.yml, .github/workflows/contracts.yml, package.json | 4 jobs (contracts/sdk/server/app). GitHub Actions runs on `orbit/guardrail-v1` (e375937) passed all jobs. Fixed: stellar-cli 30.1.0 installed via curl/tar in CI; contract build uses `npm run build:wasm` which sets `STELLAR_CLI_VERSION=30.1.0`; wasm 27,596 bytes sha256 99ca93a3... matches deployed bytecode.|
| P6 | P6-T3 README, SUBMISSION, docs | DONE | README.md, SUBMISSION.md, docs/FEATURE-GUIDE.md, docs/tour/onboarding.html, DEMO_SCRIPT.md, CHANGELOG.md | All written and reconciled to shipped source + 2026-12-31 evidence; stale claims removed (DoraHacks upload marked unverified, dead-control list corrected, verify/CI status updated). Tour verified in Playwright earlier: 9 slides, arrow-key nav, no external requests/errors. |
| P6 | P6-T4 Publish repo + live link | DONE | README.md, GitHub repo eleven-smg/guardrail, GitHub Pages | Repo public on `orbit/guardrail-v1`; hosted app https://glorybuilds.github.io/guardrail/ HTTP 200 verified 2026-12-31 via `scripts/verify.mjs` and direct check; bundle contains Get test USDC + mobile About nav |
| P7 | P7-T1 Demo video script + recording | DONE | DEMO_SCRIPT.md, demo-video.mp4 | `demo-video.mp4` committed (4,804,619 bytes; 104.588 s; 1920x1080; H.264+AAC; 11 narrated scenes), verified with ffprobe/frame inspection. DoraHacks upload tracked separately below and remains unverified. |
| P8 | P8-T1 Judge verification | PARTIAL | scripts/verify.mjs, scripts/deploy.mjs, README.md | 2026-12-31 re-run: `verify --offline` PASS 7 / FAIL 0 / WARN 0 / SKIP 6 (21.0 s); live `verify` PASS 13 / FAIL 0 (31.0 s; ledger 6538012, stats 37/28/24, volume 250000000/25 TUSD, token decimals 7, app HTTP 200); `deploy --dry-run` matches 27,596-byte wasm; CI jobs contract/sdk/server/app all green. **Pending**: clean-clone cold verification (fresh clone, install, test, verify) not yet recorded.|
| P8 | P8-T2 Release tag + backlog triage | DONE | CHANGELOG.md, git tag v1.0.0, DONE.md, BACKLOG.md | `v1.0.0` tag exists (release commit `4d49d6c`); CHANGELOG/DONE/PROGRESS updated; working tree docs/CI corrections pending final commit |
| P8 | DONE.md + DoraHacks BUIDL | PARTIAL | DONE.md, SUBMISSION.md, demo-video.mp4 | DONE.md written and audited 2026-12-31; SUBMISSION.md and video ready in repo. **DoraHacks BUIDL/video upload is external and NOT verified from this workspace — do not claim uploaded.** |

## Remaining gaps (audit 2026-12-31)

- **P4-T5** cold-seed `<60 s` acceptance not met in recorded evidence (92.27 s; single 57.3 s spot check not a full repeated run). Idempotent resume + Reset verified.
- **P6-T2** CI workflow fix committed (e375937); green GitHub Actions run completed with all 4 jobs passing.
- **P8-T1** clean-clone cold verification not recorded (all checks passed in the existing workspace 2026-12-31).
- **DoraHacks upload** BUIDL/video not verified — external manual action required.
- Product gaps (intentional/roadmap): no Freighter/Wallet Kit/passkey signer; no UI for plan name/price/period edit, admin `set_paused`, or policy subject change; server API not consumed by hosted app; only DemoShop is a signable merchant; testnet only / unaudited / TUSD not real USDC.
