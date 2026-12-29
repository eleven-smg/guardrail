# Guardrail — Roadmap & Completion Audit

Status legend: **DONE** (real evidence exists), **PARTIAL** (code/artifact exists, verification incomplete), **NOT DONE**, **BROKEN**.

Last audited: 2026-12-29T14:34Z (before P4-T5 cold-seed re-verification).

| Phase | Task | Status | Artifact(s) | Verification evidence |
| --- | --- | --- | --- | --- |
| P0 | P0-T1 Bootstrap repo + planning files | DONE | MAP.md, QUEUE.json, STATE.json, PROGRESS.md, DECISIONS.md, BACKLOG.md, SUBMISSION.md | Repo initialized, trackers maintained each task |
| P1 | P1-T1 Rust workspace + wasm build | DONE | contracts/guardrail, contracts/dusdc | wasm32v1-none release build; 27596-byte guardrail.wasm |
| P1 | P1-T2 Testnet deploy TUSD + guardrail | DONE | deployments/testnet.json | guardrail `CBXDUQIFG7MUQ3B7ZKI7WEHHYKNAH7DPE5XDOMHJIAS5SV4W5N5LPIBL` deploy tx `983f456b...`; TUSD `CBHJCT32QTBFTCW7MMUV4UYRHFYYWCFRVTXPGR3FFY6X2W3SGFMJOGYQ` deploy tx `7fa73471...` |
| P2 | P2-T1 Policy module + tests | DONE | contracts/guardrail/src/policy.rs, errors.rs, storage.rs, test.rs | 47/47 host tests pass |
| P2 | P2-T2 Subscription module + tests | DONE | contracts/guardrail/src/subscription.rs | 47/47 host tests pass incl. NotDue, pause/cancel, price hike, token mismatch |
| P2 | P2-T3 Redeploy + on-chain smoke | DONE | scripts/smoke.mjs, deployments/smoke-result.json | 9 real SUCCESS txs + 4 rejected simulations (#11/#13/#23/#19) on testnet |
| P3 | P3-T1 TypeScript SDK | DONE | sdk/src/*, sdk/test/* | 115/115 vitest tests; tsc clean; error namespace remap |
| P3 | P3-T2 Backend indexer + REST API | DONE | server/src/indexer.ts, index.ts, routes.ts | 27/27 server vitest tests; GET /api/health verified |
| P3 | P3-T3 Backend faucet + relayer | DONE | server/src/faucet.ts, relayer.ts | 27/27 tests incl. signature-preserving fee-bump relayer |
| P4 | P4-T1 Frontend shell + signer + chain layer | DONE | app/src/App.tsx, lib/store.ts, lib/chain.ts, components/* | Fresh vite build 678 modules; tsc clean; live testnet reads in browser |
| P4 | P4-T2 Owner dashboard | DONE | app/src/pages/Dashboard.tsx, components/PolicyCard.tsx, PolicyFormModal.tsx | Pause/resume/create/edit/top-up/withdraw/revoke verified in browser with real testnet tx hashes (PROGRESS 2026-12-29) |
| P4 | P4-T3 Subject view + spend log | DONE | app/src/pages/Allowance.tsx, Activity.tsx | Remaining shown from chain; Stellar Expert testnet tx links verified in browser |
| P4 | P4-T4 Merchant checkout + subscriptions | DONE | app/src/pages/Checkout.tsx, Subscriptions.tsx | Allowed spend tx, over-cap #11 reject, non-allowlisted #13 reject, charge tx, NotDue #19 reject, pause/resume/cancel, plan publish+subscribe verified |
| P4 | P4-T5 Judge Mode one-click seed | PARTIAL | app/src/lib/seed.ts, app/src/pages/Landing.tsx | Reset + idempotent resume verified; cold seed succeeded (61s/90s) before pipelining; pipelined parent-create/kid-funded code built, <60s cold run verification pending |
| P5 | P5-T1 End-to-end integration pass | DONE | scripts/e2e-demo.mjs, deployments/e2e-result.json | `node scripts/e2e-demo.mjs` passed 2026-12-29T15:58:13Z: 9/9 beats, 17 confirmed txs, 7 rejected simulations (#11/#13/#8/#19/#18/#17/#9); policies #19/#20/#21, plan #14, subscription #14 |
| P5 | P5-T2 Bug bash + UX hardening | NOT DONE | app/src | Need mobile check, dead-control fixes, human-readable error copy review |
| P6 | P6-T1 Contract test coverage expansion | DONE | contracts/guardrail/src/test.rs | 47/47 tests (>=30); wasm 27596 bytes sha256 `99ca93a3...` matches deployed bytecode |
| P6 | P6-T2 CI workflow | PARTIAL | .github/workflows/ci.yml | 4 jobs written (contracts/sdk/server/app); YAML validation + first GitHub Actions run pending |
| P6 | P6-T3 README, SUBMISSION, docs | NOT DONE | README.md, SUBMISSION.md, docs/FEATURE-GUIDE.md, docs/tour/onboarding.html | README stub, SUBMISSION has TBDs, docs/tour missing |
| P6 | P6-T4 Publish repo + live link | PARTIAL | GitHub repo eleven-smg/guardrail | Branch pushed to origin; live link not yet published/verified |
| P7 | P7-T1 Demo video script + recording | NOT DONE | DEMO_SCRIPT.md (missing), docs/ video (missing) | Must write script, record real demo, upload to DoraHacks |
| P8 | P8-T1 Judge verification | NOT DONE | scripts/verify.mjs (missing), scripts/deploy.mjs (missing) | Need clean-clone verification and one-command verify |
| P8 | P8-T2 Release tag + backlog triage | NOT DONE | CHANGELOG.md, git tag v1.0.0 | Tag/CHANGELOG missing |
| P8 | DONE.md + DoraHacks BUIDL | NOT DONE | DONE.md (do not create until all tasks done), DoraHacks submission | Submit/edit BUIDL with repo, live URL, video, contract IDs/tx hashes |

## Remaining gaps (audit 2026-12-29, updated 16:05Z)
- P4-T5 cold-seed <60s verification with pipelined seed.
- P5-T2 UX hardening (dead controls, mobile nav, error copy).
- P6-T2 CI workflow; P6-T3 docs/FEATURE-GUIDE/tour; P6-T4 Pages live link.
- P7 DEMO_SCRIPT.md + real recorded demo video.
- P8 scripts/verify.mjs, scripts/deploy.mjs, clean-clone verification, CHANGELOG, tag, DONE.md, DoraHacks submission.
