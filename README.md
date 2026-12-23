Guardrail — programmable spending rules for smart accounts.

## Project Summary
Guardrail enforces spending rules on-chain. An owner grants a subject — a child, a teammate, or an AI agent — a **policy**: a per-transaction cap, a weekly/monthly budget, a merchant allowlist, and an expiry. The allowance sits in a vault held by the Soroban contract, and every payment (a one-off spend or a recurring subscription charge) runs the same rule check and reverts with a typed error if any limit is broken. Owners can pause, resume, or instantly revoke-and-refund a policy. Deployed to Stellar Testnet; Judge Mode seeds a parent, a teen, a merchant, and an agent so every rule path is clickable.
