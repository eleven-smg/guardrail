# SUBMISSION — Stellar Hacks: Full Orbit · Guardrail

> Status: **IN PROGRESS** — finalized in P6-T3/P7-T1.

## Track
Guardrail — programmable spending rules for smart accounts.

## Deployed contracts (Stellar Testnet)
_Deployed to Stellar Testnet (P1-T2). Every contract ID below has a matching deploy tx hash and was verified live with `stellar contract invoke`._

| Contract | ID | Deploy tx |
|---|---|---|
| Guardrail (policy engine) | `CBXDUQIFG7MUQ3B7ZKI7WEHHYKNAH7DPE5XDOMHJIAS5SV4W5N5LPIBL` | `983f456b47a4b9eb2644d6f03b52d3fcd9acee93cd015c9c251ea7d483e5eed3` |
| Test USDC (TUSD) | `CBHJCT32QTBFTCW7MMUV4UYRHFYYWCFRVTXPGR3FFY6X2W3SGFMJOGYQ` | `7fa73471b06d20e91319ec76a67d798614477024160ccfc04ce4feb495a7f158` |

Network passphrase: `Test SDF Network ; September 2015`
RPC: `https://soroban-testnet.stellar.org`

## Links
- Live app: TBD
- Public repo: TBD
- Demo video: TBD (script in `DEMO_SCRIPT.md`)

## What was built
Guardrail enforces spending rules on-chain. An owner grants a subject — a child, a teammate, or an AI agent — a **policy**: a per-transaction cap, a weekly/monthly budget, a merchant allowlist, and an expiry. The allowance sits in a vault held by the Soroban contract, and every payment (a one-off `spend` or a recurring subscription `charge`) runs the same rule check and reverts with a typed error if any limit is broken. Owners can pause, resume, or instantly revoke-and-refund a policy. Deployed to Stellar Testnet; Judge Mode seeds a parent, a teen, an AI agent and a merchant so every rule path is clickable.
