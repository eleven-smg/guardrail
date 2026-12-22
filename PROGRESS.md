# PROGRESS — Guardrail

Append-only log. Newest at the bottom.

## 2026-12-20 · Day 1

- **03:25 UTC** Sprint start. Repo initialized at `C:\Users\Devine\full-orbit\guardrail` (branch `main`).
- **03:30 UTC** P0-T1 done: Phase 0 planning files written (MAP, QUEUE, STATE, PROGRESS, DECISIONS, BACKLOG, SUBMISSION). Scope locked for v1.0. 22 queued tasks, 8 phases.
- Environment notes: rustup had no toolchain; two install attempts failed on component rename (shared download dir contention). Retrying `rustup toolchain install stable --profile minimal`. `gh` CLI not logged in; `GITHUB_MCP_TOKEN` resolves to user `eleven-smg` and may be usable for repo creation/Pages in P6-T4.

## 2026-12-22 · Day 2

- **P1-T1 done** — wasm builds verified with `stellar contract build` (repo-local GNU toolchain, `wasm32v1-none`): `guardrail.wasm` 27,588 B (hash `43b3232c…`), `dusdc.wasm` 6,358 B (hash `2c31729…`).
- **P1-T2 done** — deployed to Stellar Testnet. Test USDC (TUSD) `CBHJCT32QTBFTCW7MMUV4UYRHFYYWCFRVTXPGR3FFY6X2W3SGFMJOGYQ` (tx `7fa73471…`, 2026-12-22). Guardrail policy `CD5UZPJFYREF4XDQCTL32IU6UKG5XG6DY2UACJCVE5LZNTNZ75NM4ZEF` (tx `883d1807…`, 2026-12-23). `version()` → "guardrail-1.0.0" and `admin` confirmed via `stellar contract invoke`.
- **Fix** — `version()` originally returned a Soroban `Symbol` containing `-` (invalid); now returns a `String`. The first deploy `CAVKQ…` (tx `679b0357…`) is superseded by `CD5UZPJF…`.
- **Funding** — testnet Soroban deploy fees scale with wasm size; consolidated three Friendbot accounts into the deployer (~31k XLM) with `scripts/consolidate-funds.mjs` (leaves the 1 XLM base reserve per account).
- **Relabel** — the demo token is now consistently "Test USDC (TUSD)" / symbol `TUSD` across the UI, SDK, docs and deployment records (never "official USDC").
