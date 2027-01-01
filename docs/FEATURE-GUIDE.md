# Guardrail — Feature Guide

Shipped: v1.0.0 on branch `orbit/guardrail-v1` (release commit `4d49d6c`, tagged `v1.0.0`), with this documentation set audited against the shipped source on 2026-12-31.
Offline guided tour: [`docs/tour/onboarding.html`](tour/onboarding.html) (open by double-click; no network, no side effects).
Interactive app: run `npm run dev` and open the printed local URL (default `http://localhost:5173`).

This guide lists every feature that exists in the shipped code, what it means, and exactly how to use it, including defaults, limits, and controls that are missing, dead, or unverified.

---

## 1. Landing page and Judge Mode

**What it is:** The zero-install entry point. If the browser has no seeded demo state (or during seeding), the app shows the Landing page instead of the app shell. It explains the product, lists the six value propositions, shows what gets created, and offers one-button Judge Mode setup.

**How to use:**
- Open the app root (no hash, or any hash when unseeded). Click **Launch Judge Mode** (or **Continue with Judge Mode** if demo keys already exist in this browser).
- The right card switches to live setup progress with eight steps:
  1. Create 4 demo identities in your browser
  2. Fund them on Stellar testnet (Friendbot)
  3. Mint test USDC into the parent wallet
  4. Create 3 on-chain spending policies
  5. Fund the policy vaults
  6. Publish 2 merchant subscription plans
  7. Opt into subscriptions
  8. Load the dashboard
- A second button inside the "What gets created" card reads **Create demo accounts & policies** and starts the same seed.
- When seeding completes, a toast says "Judge Mode is live" and the app navigates to `#/dashboard`.

**What gets seeded:**
- Four throwaway ed25519 keypairs generated locally and stored in `localStorage` under `guardrail.demo.v1`:
  - **Ada Reyes** (`parent`) — Parent · owner. Creates policies, funds vaults, can pause/resume/edit/revoke.
  - **Maya** (`kid`) — Teen · spender. Subject of the weekly and book policies.
  - **DemoShop** (`merchant`) — Merchant. Signs plans and subscription charges.
  - **Scout** (`agent`) — AI agent · spender. Subject of the API budget policy.
- Four local merchant entries (`DemoShop`, `BookNook`, `WeatherAPI`, `Corner Store`). Only DemoShop is a signing actor; BookNook/WeatherAPI/Corner Store are deterministic-per-browser recipient addresses generated on first seed (BookNook is on Maya's book allowlist; Corner Store is on no allowlist and is used for the rejection demo).
- Three policies:
  - **Maya — weekly allowance**: $10 max per purchase, $20 per week, allowlist DemoShop only, $40 vault, expires in 90 days.
  - **Maya — book budget**: $15 max per purchase, $25 per month, allowlist DemoShop + BookNook, $25 vault, expires in 90 days.
  - **Scout — API budget**: $2 max per purchase, $20 per month, any merchant (no allowlist), $20 vault, expires in 60 days.
- Two plans on DemoShop: **DemoShop Pro** ($5/month) and **DemoShop Plus** ($9/month).
- Two subscriptions: DemoShop Pro on the weekly policy (signed by parent) and DemoShop Plus on the book policy (signed by Maya/`kid`). Subscribing does not charge immediately.
- Vault funding total: $85 (40 + 25 + 20) in TUSD; parent and Maya each mint test TUSD from the TUSD faucet as needed (10,000 TUSD per faucet call, 60 s cooldown per address).

**Behavior and limits:**
- Seeding is idempotent: existing local actors are reused, and existing matching on-chain plans, policies, funds and subscriptions are detected and reused instead of duplicated.
- Seeding resumes from partial state (existing policy IDs/plan IDs/sub IDs are reconciled with chain state).
- Funding calls to Friendbot run in parallel; policy creation (parent) pipelines with vault funding (Maya), plans run in parallel, and the two subscriptions are submitted sequentially on purpose.
- Measured cold-seed time on the live GitHub Pages app (2027-01-01, two consecutive fresh-browser runs): **47.33 s** and **48.97 s** from click to `seededAt` (dashboard loaded at 51.1 s / 52.05 s) — both under the `<60 s` acceptance target (`deployments/cold-seed-result.json`, `deployments/cold-seed-dashboard.png`). Earlier runs before pipelining were 61 s, 90 s, and 92.27 s under parallel load (kept as `previousRun` history). The landing copy says "about 50 seconds", matching the measured cold-seed time.
- Friendbot is rate-limited: if an account cannot be funded, seeding stops with an error toast ("Judge Mode hit a snag") and names the actor. Wait a few seconds and retry.
- Seed requires contract IDs in `app/src/deployments.json` or `VITE_CONTRACT_ID` / `VITE_TOKEN_ID`; otherwise the app shows **Guardrail needs contract addresses** with the local deploy hint.
- The header's `v1.0.0` text is a real external link to `https://github.com/eleven-smg/guardrail` (new tab); it is hidden on the smallest screens (`sm` and up only). It is not a version switcher.
- Landing footer states testnet only, MIT license, Built for Stellar Hacks: Full Orbit.

---

## 2. App shell, navigation, and signer switching

**What it is:** Once seeded, the app shows a responsive shell with desktop sidebar (`lg` and up), mobile top bar and bottom nav, live testnet status card, and active-signer switcher.

**How to use:**
- Desktop sidebar nav: **Policies** (`#/dashboard`), **Allowance** (`#/allowance`), **Checkout** (`#/checkout`), **Subscriptions** (`#/subscriptions`), **Activity** (`#/activity`). Click the Guardrail logo to return to Policies. A bottom link **About & contracts** opens `#/about`.
- Mobile top bar: logo + active signer switcher. Mobile bottom nav: six items — Policies, Allowance, Checkout, **Subs** (short label for Subscriptions), Activity, **About** — so every view is reachable without a sidebar. The active item is highlighted and marked `aria-current="page"`.
- **Testnet live** card shows a green pulse, a **Contract** link to Stellar Expert (`explorerContract(config.contractId)`), and a static **TUSD** label for the token.
- **Active signer** switcher (sidebar bottom on desktop, top right on mobile): opens a "Sign as" menu with all four actors, their name/role/address, and a check mark on the current actor. Clicking an actor sets `activeActor`; it also shows a copyable "This address" row.
- URL hash routing: `#/dashboard`, `#/allowance`, `#/checkout`, `#/subscriptions`, `#/activity`, `#/about`. Unknown hashes fall back to `dashboard`. Hash changes are synced with browser navigation.

**What the active signer actually controls:**
- It selects which actor is displayed in the switcher and controls the subject view on Allowance (Scout if active signer is Scout, otherwise Maya), the default payer on Checkout (Maya or Scout; parent/merchant active signer falls back to Maya), and the wallet that receives **Get test USDC** faucet mints on Policies (signed by that active actor).
- It does not change who signs owner/merchant-only actions: policy actions are always signed by the parent actor, plan creation and charges by the merchant actor, subscribe/pause/resume/cancel subscription by the parent actor (with explanatory signer hints where relevant). The UI labels the signing role; there is no hidden privilege escalation.

**Chain refresh:**
- While seeded and on the app shell, chain data refreshes immediately on signer change and every 20 s while the tab is visible (`document.hidden` pauses polling).
- Dashboard has a manual **Refresh chain state** control. Subscriptions has a refresh icon button.

---

## 3. Policies (owner dashboard)

**Route:** `#/dashboard` — default app view after seeding.

**Summary cards (top):**
- **Protected** — total TUSD vault balance across all parent-owned policies (revoked policies hold 0).
- **Active policies** — count of parent-owned policies that are not paused and not revoked, with total count hint.
- **Budget left** — sum of `remainingPeriod` across all non-revoked parent-owned policies ("across all periods" hint).
- **Blocked attempts** — count of rejected session activity entries, with "rejected on-chain" hint.

**Header actions:** **Get test USDC** (faucet), **Activity** (navigates to `#/activity`), **New policy** (opens create modal).

**Get test USDC faucet:** mints 10,000 TUSD to the **active signer's** wallet via the token's `faucet(to)` (signed by that actor). Records a `faucet` activity entry ("Test USDC claimed · <actor> · TUSD faucet", 10,000 USDC) and shows toast "Test USDC claimed". Disabled while any dashboard action is busy. The token enforces a 60 s per-address cooldown (`FaucetCooldown` token error #5); switch actor or wait to claim again. Works for any of the four seeded actors, not only the parent.

**Policy cards:** One card per parent-owned policy, showing:
- Subject avatar, policy label (or `Policy #id`), "for <subject> · #id"
- Status badge: **Active** (green), **Paused** (amber), **Expired** (red), **Revoked** (red, card dimmed)
- Remaining amount for the current period, period budget total, progress bar (turns amber above 80% used, amber when paused, red when expired/revoked), "spent" amount, and "resets <relative time>"
- Chips (non-compact): per-purchase cap, merchant allowlist names or "Any merchant", expiry time or "no expiry"
- Vault balance in TUSDC (label "USDC" in UI)
- Action buttons (hidden/disabled when policy is revoked): **Top up**, withdraw (arrow icon button, locked to non-revoked), pause/resume (pause/play icon, locked to non-revoked), edit rules (gear icon, locked to non-revoked), revoke and refund (red trash icon, locked to non-revoked). Buttons are disabled while that card's action is busy.
- Empty state when there are no policies: "No policies yet" with **Create your first policy**.

**Create policy modal (New policy):**
- Fields and defaults: Policy name (empty, max length 48), Spender select (Maya/Scout, default Maya), Resets select (Every day / Every week default / Every month / Every year), Max per purchase (default `10`), Budget per period (default `20`), Expires in days, 0 = never (default `90`), Initial funding (default `40`).
- Where can it be spent: checkbox **Any merchant** (unchecked by default; disables/grays the merchant grid), or click merchant tiles to toggle the allowlist. New-policy modal pre-selects DemoShop.
- Validation before submit: amounts must parse as positive numbers; caps > 0; per-purchase cap <= period budget; at least one merchant selected unless "Any merchant"; a non-empty policy name. Errors appear as toasts.
- Saving calls `create_policy` signed by parent, then, if initial funding > 0, calls `fund_policy` from the parent wallet. On success the new policy ID is stored and the form closes; the list refreshes after ~600 ms.
- Contract-side validation also applies: caps positive, period in [1 hour, 366 days], expiry either 0 or in the future.
- Note: the UI offers four period presets only (day/week/month/year = 86,400 / 604,800 / 2,592,000 / 31,536,000 seconds); the contract itself accepts any period between 1 hour and 366 days.

**Edit policy modal (gear button):**
- Same fields pre-filled from the policy (label, subject select, period derived from seconds, caps, expiry days rounded from `expiresAt`, allowlist); initial funding field is hidden.
- Saves with `update_policy` signed by parent. Rules apply to the next payment immediately. Cannot un-revoke or edit a revoked policy (controls hidden).
- **Fixed in edit mode:** the **Spender** dropdown is disabled (`disabled` + `aria-disabled`) with the hint "Spender cannot be changed after creation."; `update_policy` cannot change the subject. The footer note also states "The spender is fixed at creation."

**Top up modal:**
- Quick amount buttons `$10`, `$25`, `$50`, `$100`; free-text amount input default `25`; hint shows parent wallet TUSD balance.
- Validates parse, positive amount, and parent balance sufficiency (`Not enough test USDC` toast otherwise). Submits `fund_policy` from parent and refreshes.

**Withdraw (arrow icon button):**
- If vault balance is 0, shows info toast "Nothing to withdraw". Otherwise asks for confirmation ("Withdraw remaining funds? ... returns to Ada Reyes. The policy stays active with an empty vault.") and calls `withdraw` for the full balance to the parent. Policy stays active.

**Pause / Resume (pause/play icon):**
- Calls `pause_policy` or `resume_policy` signed by parent with no confirmation modal. Paused blocks spends and charges (`PolicyPaused #8`) but still allows owner withdraw/revoke. Toasts confirm the state.

**Revoke (trash icon):**
- Confirmation modal: "Revoke this policy? This is permanent. <balance> left in the vault is refunded to Ada Reyes, and every future spend is rejected." Confirm button **Revoke policy** (danger).
- Calls `revoke_policy` signed by parent. Vault refunds to owner. Policy is terminal: further spends reject `PolicyRevoked #9`; action buttons disappear and card shows Revoked.

**Bottom cards:**
- **Blocked attempts** — up to 4 most recent rejected session activity entries, showing error name, `#code`, detail, and relative time. Empty state links to Checkout.
- **On-chain proof** — up to 6 most recent confirmed session transactions with tx hash links to Stellar Expert. Header link **Contract ↗** opens the contract on Stellar Expert.

**Defaults/limits:** amounts in the UI are entered in TUSD units (7 decimals, converted to stroops). Only parent-owned policies appear on this page. Revoked policies still appear (dimmed). Spend counts/remaining values come from live chain reads; the blocked/transaction lists are session history stored in this browser (`localStorage`, capped at 200 activity entries).

---

## 4. Allowance (subject view)

**Route:** `#/allowance` — nav item **Allowance**. Viewer is Scout when the active signer is Scout, otherwise Maya.

**What it shows:**
- Header "<Name>'s allowance" with a Teen or AI agent badge, subtitle that the numbers are read live from testnet, and **Make a purchase** button (goes to Checkout).
- Empty state if the subject has no non-revoked policies: "No allowance yet" with **Back to policies**.
- Primary policy card:
  - Ring showing percentage of period budget remaining and the remaining amount (`left this week/month/...`)
  - Policy label, Active/Paused badge, max per purchase, reset relative time
  - Stats: Vault balance ("funded by owner"), Per purchase, Spent (`of <period cap>`)
  - Chips: allowlist merchant names or "Any merchant"; expiry time or "no expiry"; "auto-stops" chip when an expiry exists
- Additional subject policies (beyond the first) render as compact PolicyCards below (read-only, no action buttons).
- **Recent purchases** card: up to 8 spend activity entries for the viewer, with success/rejected dot, detail, relative time, error name + code if rejected, amount, and Stellar Expert tx link when a hash exists. **View all** opens Activity.
- **What you can do** card: remaining per-purchase amount, allowed merchants, next budget reset, and a note that the subject cannot raise their own limits.

**Limits:** only non-revoked policies are listed; the primary policy is the first returned policy (no selector). Activity is session-local.

---

## 5. Checkout (merchant / subject payment demo)

**Route:** `#/checkout` — nav item **Checkout**. Badge "Try to break it".

**How to use:**
- **Pay as** select (top right or "Paying as" card **Switch** link): choose Maya or Scout. Changing it sets the active signer and clears the selected policy/verdict.
- **Buy from** grid: click a merchant card (DemoShop, BookNook, WeatherAPI, Corner Store). Each shows the note and a green/red dot indicating whether the selected policy allows that merchant.
- **Amount (test USDC)** input with hint "Max per purchase: ..." and quick buttons `$2`, `$5`, `$8`, `$15`, `$25`, `$60`. Default amount `8`.
- **Pay from policy** select: lists non-revoked policies for the chosen spender (defaults to the first policy). Default spender/merchant/amount: Maya, DemoShop, `8`.
- **Check against the contract** (ghost button): simulates only, submits nothing. Calls `can_spend` + `policy_status`; if `can_spend` is false, it also simulates the real `spend` to obtain the exact contract error code. Renders a verdict panel: **Allowed by the contract** (with remaining period amount) or **Blocked by the contract** (Error `#code` badge, name, human-readable message, hint). Shows "Simulating against testnet…" while running. **Stale verdict reset:** changing spender, merchant, policy, or amount (typing or preset; Quick attack buttons) immediately resets the verdict to the idle prompt, so an old result is never shown for new inputs.
- **Pay <amount>** (primary button): submits a real signed transaction as the chosen spender. If allowed, vault → merchant transfer confirms, success toast includes tx hash, and UI refreshes. If a rule blocks it, the prepare simulation throws, no transaction is submitted, a toast explains the contract error, and Activity records the rejection with code/name/hint.
- **Human-readable errors:** error toasts and verdicts come from `explainTxError` — typed contract errors keep their name, message and hint, while network/timeout failures show "Network error - check your connection and try again" with the hint "Nothing was signed or submitted. Check your internet connection and try again." Unknown failures fall back to the SDK `explainError`. Raw RPC noise is not shown as the primary error.
- Right-hand **Paying as** card shows actor name/role, copyable address, and (when a policy is selected) Policy #, Vault balance, Period left, Merchant allowed/not on allowlist.
- **Quick attacks** card: buttons **Over the per-purchase cap** (sets amount `75`), **Merchant not on allowlist** (selects Corner Store), **Empty the vault** (sets amount `999`). Each only changes the form; click Check or Pay to run it. **See every blocked attempt** goes to Activity.

**Expected outcomes with seeded data (Maya + DemoShop):**
- $8 to DemoShop from weekly allowance: allowed, vault decreases, period remaining decreases.
- $75: `OverPerTxCap (#11)`.
- $8 to Corner Store: `MerchantNotAllowed (#13)`.
- $8 to DemoShop from weekly allowance when period budget is low: could return `OverPeriodCap (#12)`; $999 could hit `OverPerTxCap (#11)` first because per-tx cap is checked before balance — the exact code shown comes from the contract simulation order.
- Scout API budget with DemoShop: $2 per purchase allowed at any merchant; above $2 returns `OverPerTxCap (#11)`.

**Limits:** blocked attempts are rejected during simulation before signing/submitting, so they have an error code and no tx hash (this is how Soroban enforces rules). The checkout uses TUSD only. Merchant cards are demo addresses; any merchant can be the transfer recipient, but only DemoShop signs plans/charges.

---

## 6. Subscriptions (plans, pull charges, subscriber controls)

**Route:** `#/subscriptions` — nav item **Subscriptions**. Badge "Pull payments".

**Merchant plans card:**
- Lists all plans from chain (`listPlans`) with name, active/paused badge, price per period, and count of active non-paused subscribers (header badge shows total plan count).
- Each active plan has two buttons: **Pause** and **Subscribe**. A paused plan shows **Activate**; its **Subscribe** button is disabled with title "Activate the plan before subscribing".
- **Pause / Activate** (merchant-signed): calls `guardrail.prepareUpdatePlan(merchant, planId, plan.price, plan.periodSeconds, !plan.active)` — i.e. toggles only the active flag with the current price/period. Pausing blocks subscription charges (`PlanInactive #20`) and new sign-ups; activating restores both. Toasts: "Plan paused" / "Plan activated"; records an activity entry of kind `plan` titled "Plan paused" / "Plan activated".
- Empty state: "No plans yet".
- **New plan** button in the header opens **Publish a plan** modal:
  - Plan name default `DemoShop Premium`, max length 40
  - Price (USDC) default `7`, must parse positive
  - Billed select: Weekly (`604800` s), Monthly default (`2592000` s), Yearly (`31536000` s)
  - **Publish plan** signs `create_plan` as the merchant actor and refreshes.
- **Limits:** Pause/Activate is the only plan management control in the UI. There is no UI to edit a plan's name, price, or billing period (the contract/SDK `update_plan` accepts price/period; price changes affect future charges only) and no delete-plan action.

**Your subscriptions card:**
- Lists subscriptions for parent and Maya (merged by id from chain). Each row shows plan name, status badge (**due now** if next charge time <= now, **active**, **paused**, **cancelled**), amount/period, next charge relative time, charged count, and "via <policy label>".
- **Charge now** button (only when active and not paused): signed by the merchant actor via `charge`. If due, succeeds and shows a toast with tx hash; a second immediate attempt rejects with `NotDue (#19)`. The button is still clickable when not due and will show the rejection toast.
- Pause / Resume icon button (when active): signed by parent, calls `pause_subscription` / `resume_subscription`. Paused blocks charges (`SubscriptionPaused #18`).
- Cancel icon button (when active): danger confirm ("Cancel this subscription? DemoShop will not be able to charge you again for <plan>.") then `cancel_subscription` signed by parent. Cancelled subscriptions cannot be charged (`SubscriptionInactive #17`).
- If charges occurred, shows total collected and last charged relative time.
- Refresh icon button in the card header re-reads chain state.
- Empty states for plans and subscriptions.

**Subscribe modal:**
- Shows plan price.
- **Pay from policy** select lists only non-revoked policies whose `perTxCap >= plan price`; displays label and max per purchase / budget per period. If none qualify, shows "No eligible policy" and disables Subscribe.
- Displays a signer hint if the active signer is not the parent.
- Subscribing does not charge immediately; it calls `subscribe` signed by the parent actor with the selected policy.
- Contract checks on subscribe include: policy owned by subscriber or allowed caller (`NotAuthorized`/`NotPolicyOwner`), plan exists and active (`PlanInactive #20`), merchant on policy allowlist (`MerchantNotAllowed #13`), price <= per-tx cap (`OverPerTxCap #11`), token match (`TokenMismatch #16`), no duplicate active subscription for the same policy+plan (`AlreadySubscribed #24`), price/per-tx validated.

**Explainer card "How recurring billing stays safe":** subscriber signs once (policy with period cap + merchant allowlist), merchant pulls at most once per period and never above plan price, price hike above cap is rejected, subscriber can cancel instantly.

**Recent charges card:** up to 8 session activity entries of kind charge/subscribe, with amount, tx link for success, `#code` badge for rejected, or pending badge.

**Limits:** `charge` enforces due time and policy rules on-chain; price changes via `update_plan` affect future charges only (SDK/contract only, no UI). The demo cannot advance time, so charging the same subscription twice in one period always rejects `NotDue`.

---

## 7. Activity

**Route:** `#/activity` — nav item **Activity**, badge "Live session".

**Summary cards:**
- **Confirmed on-chain** — count of session activity entries with status success and a tx hash
- **Rejected by contract** — count of session rejected entries ("blocked before funds moved")
- **Chain volume** — contract-wide `stats.volume` in TUSD
- **On-chain totals** — contract-wide `stats.policies` policies · `stats.subscriptions` subscriptions

**Filters:** All (default), Confirmed, Rejected, Purchases (`kind === spend`), Subscriptions (`kind` in charge/subscribe/plan).

**Rows:** title, kind chip (Setup, Policy, Funding, Purchase, Recurring charge, Subscription, Pause, Resume, Revoke / cancel, Plan, Faucet, Withdrawal), "simulation" chip when rejected during simulation, error name + detail, hint, amount, Stellar Expert tx link for confirmed rows, `error #code` badge for rejected rows with a code, pending badge, relative time.

**Footer notice:** blocked attempts are rejected during Soroban simulation before signing/submission, so they have an error code not a hash; session history lives in this browser only; chain totals above are read from testnet.

**Limits:** session activity is localStorage-backed and capped at the newest 200 entries. Refreshing the page keeps it; **Reset demo** clears it. Confirmed/Rejected/Purchases/Subscriptions filter session items, while chain volume/totals are global contract stats.

---

## 8. About & contracts

**Route:** `#/about` — desktop sidebar link **About & contracts**; on mobile the sixth bottom-nav item **About**.

**Cards:**
- **Deployed on Stellar testnet**: shows the Guardrail policy engine contract ID (copy button + explorer link), Test USDC (TUSD) contract ID with note that it is purpose-built for the demo and not real USDC, network name/passphrase, deployed date, and "contract version guardrail-1.0.0". Explains the app talks directly to Soroban RPC.
- **Session state**: lists the four actors with emoji/name/role, live TUSD balance when loaded, and Stellar Expert account link. Warning that TUSD is a demo token and secret keys live in localStorage for this browser. **Reset demo / clear browser keys** button (danger):
  - Opens a confirmation modal: "Reset demo and clear browser keys? This clears the local keys and session history stored in this browser. On-chain policies and subscriptions remain on testnet but become orphaned because nobody has their keys anymore." Confirm **Reset demo**.
  - Calls `resetDemo()`: aborts any in-flight seed, clears chain cache, resets store (keys, merchants, IDs, activity, seededAt) in localStorage, sets hash to `#/`, and emits toast "Demo reset" with body "Browser keys and session history cleared."
  - Does not revoke or refund on-chain policies; they remain but keys are gone.
  - Quick links **Policies** and **Activity**.
- **How enforcement works**: three cards describing vault per policy, ordered checks (revoked → paused → expiry → allowlist → per-tx cap → period cap → vault balance), pull subscriptions with the same policy validation.
- **Contract error codes**: full table of 24 Guardrail codes (see below).
- **Roadmap**: Now / Next / Later / Never cards (now: on-chain policies/subscriptions/vaults/instant revoke/embedded demo signer; next: Freighter/Wallet Kit adapters, passkey signers; later: recurring charge keeper with fee-bump sponsorship, indexer REST API, multi-asset vaults; never: custody of user funds or real-money operation without audits).

---

## Contract error codes

| Code | Name | Meaning |
|---|---|---|
| 1 | `NotAuthorized` | Caller signed for an address that does not own the resource |
| 2 | `PolicyNotFound` | No policy with that id |
| 3 | `PlanNotFound` | No merchant plan with that id |
| 4 | `SubscriptionNotFound` | No subscription with that id |
| 5 | `InvalidAmount` | Amount must be strictly positive |
| 6 | `InvalidCaps` | Caps must be positive and per-purchase cap <= period budget |
| 7 | `InvalidPeriod` | Period must be 1 hour–366 days; expiry must be in the future |
| 8 | `PolicyPaused` | Owner paused the policy |
| 9 | `PolicyRevoked` | Policy was permanently revoked |
| 10 | `PolicyExpired` | Policy passed its expiry date |
| 11 | `OverPerTxCap` | Purchase is above the per-purchase cap |
| 12 | `OverPeriodCap` | Purchase would exceed budget left in this period |
| 13 | `MerchantNotAllowed` | Merchant is not on the policy allowlist |
| 14 | `InsufficientBalance` | Policy vault does not hold enough TUSD |
| 15 | `NotPolicyOwner` | Only the owner can perform this action |
| 16 | `TokenMismatch` | Plan and policy use different tokens |
| 17 | `SubscriptionInactive` | Cancelled subscription cannot be charged |
| 18 | `SubscriptionPaused` | Resume before charging |
| 19 | `NotDue` | Next charge date has not arrived |
| 20 | `PlanInactive` | Merchant disabled this plan |
| 21 | `AlreadyRevoked` | Policy was already revoked |
| 22 | `NotSubscriber` | Only subscriber or policy owner can change subscription |
| 23 | `ContractPaused` | Admin emergency pause is engaged (withdraw/revoke still work) |
| 24 | `AlreadySubscribed` | Active subscription already exists for this policy and plan |

TUSD token error namespace (shared 1-based numbers, remapped by the SDK for token transfer paths): 1 `NotAdmin`, 2 `TokenInvalidAmount`, 3 `TokenInsufficientBalance`, 4 `InsufficientAllowance`, 5 `FaucetCooldown` (60 s per address), 6 `NegativeNotAllowed`. Human-readable names and hints for all codes are in `sdk/src/errors.ts` and shown by the app.

---

## Contract API features

- **Policies**: `create_policy`, `update_policy`, `pause_policy`, `resume_policy`, `revoke_policy` (refunds vault, terminal), `fund_policy` (anyone can fund), `withdraw`, `spend`, views `can_spend`, `policy_status` (remaining period/tx, reset/expiry, counts, status), `get_policy`, `list_policies`, `list_subject_policies`.
- **Subscriptions**: `create_plan`, `update_plan`, `subscribe`, `charge` (due check + policy check + transfer, atomic), `pause_subscription`, `resume_subscription`, `cancel_subscription`, views `get_plan`, `list_plans`, `get_subscription`, `list_subscriptions`, `list_plan_subs`, `is_due`.
- **Admin/metadata**: `__constructor(admin)`, `version`, `admin`, `set_paused(admin, paused)` emergency stop for spends/charges (never blocks withdraw/refund; admin-only, no app UI), `stats` (policies, plans, subscriptions, volume, paused).
- **Storage**: persistent policy/plan/subscription entries with TTL threshold 30 days / extend 120 days; instance TTL bumped on entrypoints; typed events emitted for spends, charges, policy/subscription lifecycle, admin pause.
- **SDK**: `GuardrailClient` has typed prepare/read/submit helpers for every entrypoint and view; `TokenClient` handles TUSD balance/decimals/symbol/faucet/transfer; `ContractRejection`/`CONTRACT_ERRORS`/`TOKEN_ERRORS`/`explainError` provide human-readable errors with Guardrail vs token namespace separation; `toStroops`/`formatMoney`/`formatPeriod`/`formatRelative` helpers; `ensureFunded` (Friendbot with retry).
- **Server REST API**: `GET /api/health`, `GET /api/stats?source=`, `GET /api/policies?owner=`, `GET /api/plans?merchant=`, `GET /api/subscriptions?subscriber=`, `GET /api/activity?contract=&startLedger=&limit=`, `POST /api/faucet` (`{to}` → prepared tx XDR, 60 s per-address cooldown, HTTP 429 with `remainingMs`), `POST /api/relay` (`{innerTxXdr, feePayerSeed?, maxFee?}` fee-bump or fee-repriced submission preserving inner signatures). Validation errors HTTP 400, missing config 503, upstream failures 502. The frontend does not call this API.
- `scripts/smoke.mjs` (create/fund/spend allowed/pause/withdraw/resume/plan/subscribe/charge + simulation rejects, writes `deployments/smoke-result.json`), `scripts/e2e-demo.mjs` (fresh ephemeral actors, 9-beat story, 17 confirmed txs + 7 simulation rejects, writes `deployments/e2e-result.json`), `scripts/env.ps1` (sets repo-local Rust env on Windows).
- **`scripts/deploy.mjs`** (`npm run deploy`): reproducible testnet deploy using only repo-local `.stellar` identities. Default `--dry-run` validates the wasm and `deployer` identity, prints the exact `stellar contract deploy` command and post-deploy `version()` check, and changes nothing (verified 2026-12-31: 27,596-byte wasm sha256 matches recorded deployment; no files changed). `--execute` requires `STELLAR_DEPLOY_OK=1`, backs up `deployments/testnet.json`, deploys, updates `testnet.json`, and runs the read-only `version()` check. Env: `STELLAR_BIN`.
- **`scripts/verify.mjs`** (`npm run verify`): read-only judge verification, no signing or secrets. Checks runtime, deployment metadata and 64-hex deploy hashes, smoke/e2e result files, app `deployments.json` consistency, and wasm sha256; in live mode also checks RPC health, `version()`, `stats()`, token `decimals()`, recorded e2e tx SUCCESS status, and app URL reachability (warning only). `--offline` skips live checks; `GUARDRAIL_RPC_URL` overrides RPC; exit 0 when no check FAILs. Verified 2026-12-31: `--offline` PASS 7 / FAIL 0 / WARN 0 / SKIP 6 (21.0 s); live PASS 13 / FAIL 0 / WARN 0 / SKIP 0 (31.0 s; ledger 6538012, stats 37/28/24, 25 TUSD volume, hosted app HTTP 200).

---

## Dead, disabled, or unverified controls (explicit list)

- `server/src/index.ts` has no `/api/seed` endpoint (the original queue spec mentioned one, but it was not implemented). The app never calls the server; `config.apiUrl` / `VITE_API_URL` is loaded but unused.
- No in-app control for admin `set_paused` (contract-level emergency pause); the admin is the deployer key and is not held by the browser demo.
- No UI to edit a plan's name, price, or billing period (only Pause/Activate toggles `active`); `update_plan` exists in the contract + SDK. No plan delete action.
- No wallet-extension, hardware, or passkey adapter; embedded `localStorage` demo keys only.
- Subscribe always signs as the parent actor (with a signer hint when the active signer differs); plan Pause/Activate and **Charge now** sign as the merchant actor; Dashboard policy actions (create/edit/pause/resume/top up/withdraw/revoke) sign as the parent. Dashboard actions have no signer hints.
- Withdraw is an icon-only button with confirmation and is all-or-nothing in the UI (contract supports partial withdraw); compact Allowance policy cards have no per-policy actions.
- "Reset demo / clear browser keys" is local only — it does not revoke or refund on-chain policies.
- "Charge now" remains clickable when a subscription is not due so the rejection `NotDue (#19)` can be demonstrated.
- The landing header `v1.0.0` link is a real GitHub link on `sm` and wider screens; it is hidden on the narrowest screens (no version switcher).
- Edit-policy **Spender** dropdown is disabled (cannot change subject after creation).
- CI `.github/workflows/ci.yml` has 4 jobs (contracts test + wasm build, sdk, server, app). GitHub Actions run [#52959824845](https://github.com/eleven-smg/guardrail/actions/runs/52959824845) on commit `85867ea` passed all jobs. Earlier runs `4d49d6c`, `a21821c`, `fc83d9c` passed sdk/server/app and failed only the contracts job at **Build release wasm** (soroban-sdk 30.1 needs Stellar CLI v30). The workflow fix installed Stellar CLI 30.1.0 and builds via `npm run build:wasm` (`stellar contract build`); local `stellar contract build` reproduces the 27,596-byte wasm.
- Judge Mode cold-seed `<60 s` is now met: two consecutive cold-browser runs on the live app on 2027-01-01 reached `seededAt` in 47.33 s and 48.97 s (dashboard 51.1 s / 52.05 s); Reset demo from About returns to landing and clears demo state, and idempotent reload is verified. The earlier 92.27 s run (2026-12-29 under parallel load) remains in `deployments/cold-seed-result.json` as history. The landing copy now says "about 50 seconds", matching measurement.
- Fresh-clone verification (2027-01-01): a fresh clone of commit `2c82ec4` in `%TEMP%\opencode\guardrail-cleanclone` ran `npm install`, contract tests **47/47**, SDK tests **115/115**, server tests **27/27**, app typecheck and production build **678 modules** — all passed.
- This 2026-12-31 docs audit re-ran: contract host tests 47/47, SDK tests 115/115, server tests 27/27 on an isolated re-run (one combined `npm test` run hit a 5 s `/api/health` timeout under parallel load), typecheck clean across sdk/server/app, production build 678 modules, `verify --offline` PASS 7 / FAIL 0 / WARN 0 / SKIP 6 (21.0 s), live `verify` PASS 13 / FAIL 0 / WARN 0 / SKIP 0 (31.0 s, ledger 6538012, stats 37/28/24), and `deploy --dry-run` with no file changes.
