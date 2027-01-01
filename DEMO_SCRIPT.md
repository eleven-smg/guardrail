# Guardrail — Demo Video Script & Recording Checklist

Target length: **under 3 minutes** (aim 2:40). Local app only; no editing tricks needed, but keep the run recorded from a real browser against Stellar Testnet. Every confirmed action produces a fresh on-chain tx hash; the hashes below are from the recorded evidence runs and are what you should see **if you replay those exact beats** (`deployments/e2e-result.json`, `deployments/testnet.json`). A live Judge Mode run creates new hashes — capture them on screen rather than promising the old ones.

## Pre-recording setup (5 minutes)

1. Use a fresh browser profile/window with no `guardrail.demo.v1` localStorage so the Landing page shows **Launch Judge Mode**.
2. From the repo root run `npm install` (if needed) then `npm run build` and `npm run preview`, or `npm run dev`; open the printed URL (preview uses `http://localhost:4173`). Confirm the URL bar shows the local address.
3. Testnet connectivity: make sure `https://soroban-testnet.stellar.org`, `https://horizon-testnet.stellar.org`, and Friendbot respond. If Friendbot is rate-limited, wait 30–60 s or reuse a previously seeded browser profile and show **Continue with Judge Mode** instead (note in narration that the demo resumes).
4. Recording settings: 1280×720 or 1920×1080, 30 fps, browser zoom 100%, dark theme as shipped, notifications muted, cursor highlight on. Hide bookmarks bar.
5. Optional second browser tab open to `https://stellar.expert/explorer/testnet/contract/CBXDUQIFG7MUQ3B7ZKI7WEHHYKNAH7DPE5XDOMHJIAS5SV4W5N5LPIBL` for the contract proof cutaway.
6. Have this checklist open on a second monitor/device. Do one dry run of the clicks without recording.

## Shot-by-shot script

### 0:00–0:12 — Hook (Landing)

- **Screen:** Landing page hero: "Set the rules once. Money follows them." with the badge "Programmable spending rules on Stellar".
- **Action:** slow scroll from hero to the "What gets created" card showing Ada (parent), Maya (teen), Scout (AI agent), DemoShop (merchant).
- **Narration:** "Guardrail is a policy engine for Stellar smart accounts. A parent, a team lead, or an agent operator sets caps, a budget, approved merchants, and an expiry — once. Then money follows those rules on-chain, whether it's a one-off purchase or a recurring subscription."
- **Caption fallback:** "Guardrail — programmable spending rules for smart accounts on Stellar Testnet."

### 0:12–0:22 — Launch Judge Mode

- **Action:** click **Launch Judge Mode** (fallback button **Create demo accounts & policies** inside the card).
- **Screen:** setup list shows eight steps ticking from pending → active → done: create 4 identities, fund via Friendbot, mint test USDC, create 3 policies, fund vaults, publish 2 plans, opt into subscriptions, load dashboard.
- **Narration:** "One click creates four throwaway testnet wallets in this browser — a parent, a teen, an AI agent, and a merchant — funds them, and publishes three real policies and two subscriptions. No extension, no backend."
- **Expected:** dashboard opens at `#/dashboard` with toast "Judge Mode is live". Record actual elapsed time; do not claim under 60 s unless the stopwatch shows it.
- **Fallback if Friendbot stalls:** cut to a previously seeded profile, click **Continue with Judge Mode**, caption "resuming an existing testnet session".

### 0:22–0:42 — Owner dashboard

- **Screen:** Policies page (4 summary cards: Protected, Active policies, Budget left, Blocked attempts) and the three seeded policy cards.
- **Action:** point at Maya — weekly allowance ($10 per purchase, $20/week, DemoShop only, $40 vault); Maya — book budget ($15 per purchase, $25/month, DemoShop + BookNook); Scout — API budget ($2 per purchase, $20/month, any merchant).
- **Narration:** "Every rule here lives in the Soroban contract, not the app. Ada owns the policies; Maya and Scout are the spenders; each policy has its own vault. The owner can top up, pause, edit, withdraw, or revoke and refund — each action is a real testnet transaction."
- **Optional 5 s:** click **Profile/Refresh chain state** in the header to show live chain reads.

### 0:42–0:55 — Subject allowance view

- **Action:** click **Allowance** in the sidebar (or bottom nav on mobile width).
- **Screen:** ring showing remaining period budget, "max per purchase", Vault / Per purchase / Spent stats, allowlist chip, expiry chip, recent purchases.
- **Narration:** "Maya sees exactly what the contract will let her spend right now — remaining this period, max per purchase, approved shops, and when the budget resets. Only Ada can change the limits."

### 0:55–1:30 — Checkout: allowed purchase + contract rejections

- **Action:** click **Make a purchase** (or **Checkout** nav). Keep payer **Pay as Maya**, merchant **DemoShop**, amount **$8**.
- **Action:** click **Pay $8**.
- **Screen:** success toast "Payment settled on-chain" with tx link; vault drops by 8; Stellar Expert link appears in toast/On-chain proof. (Reference e2e beat 2 tx: `5abdd8879c34303c8f0ce25a3e22b40d6c547b321dbd367bce7ced0f25901486`.)
- **Narration:** "Eight dollars at DemoShop is within Maya's weekly rules. The vault pays the merchant in the same atomic contract call."
- **Action:** under **Quick attacks**, click **Over the per-purchase cap** (sets $75), then click **Check against the contract** (or **Pay $75**).
- **Screen:** red verdict panel **Blocked by the contract**, `Error #11`, `OverPerTxCap`, hint text. No funds move; no tx submitted.
- **Narration:** "Seventy-five dollars breaks the ten-dollar per-purchase cap. The contract rejects it during simulation with typed error eleven — the transaction is never even submitted."
- **Action:** click **Merchant not on allowlist** (selects Corner Store), click **Check against the contract** (amount may still be $75; to show the allowlist check cleanly set amount **$5** first).
- **Screen:** **Blocked by the contract**, `Error #13`, `MerchantNotAllowed`. (e2e reference rejects: `#11` and `#13`.)
- **Narration:** "Corner Store isn't on Maya's allowlist, so the same contract returns merchant-not-allowed, error thirteen. A compromised frontend cannot talk its way around this."

### 1:30–1:55 — Subscriptions

- **Action:** click **Subscriptions**.
- **Screen:** Merchant plans (DemoShop Pro $5/month, DemoShop Plus $9/month) and Your subscriptions (two active seeded subscriptions; Pro should be **due now**).
- **Action:** click **Charge now** on DemoShop Pro.
- **Screen:** success toast "Charge settled" with tx hash; charged count becomes 1×. (Reference e2e beat 6 charge tx: `d8e52f1c24deda0832d5588156a4fdab06adda03f7930d2bb805b8459358ebbd`.)
- **Narration:** "Merchants pull recurring charges, but each charge runs through the same policy rules. DemoShop can charge the plan price once per period."
- **Action:** click **Charge now** again immediately.
- **Screen:** error toast / rejected entry `NotDue #19`.
- **Narration:** "Try to bill twice in the same period and the contract says not-due. A price hike above the cap would be rejected the same way — the subscriber signed the ceiling."
- **Optional:** show the pause/resume and cancel icon buttons on a subscription; note they are subscriber/owner-signed actions.

### 1:55–2:15 — Pause and revoke

- **Action:** go back to **Policies**. On Maya's weekly allowance click the **pause** icon (two bars) on the card footer.
- **Screen:** card badge switches to **Paused**, toast "Policy paused". (Reference e2e pause tx: `8f416d932b5d2dcf93215976e891061d3db87ee4362c9b4727b5d5b2d1bc3726`.)
- **Action:** click **Checkout**, attempt a $2 DemoShop purchase as Maya (`Pay $2` or Check).
- **Screen:** rejection `PolicyPaused #8`.
- **Narration:** "Pause stops spending immediately, on-chain."
- **Action:** back to **Policies**, click the **play/resume** icon to resume, then click the red **trash/revoke** icon on Scout's API budget, confirm **Revoke policy**.
- **Screen:** card dims to **Revoked**; toast "Policy revoked — Vault refunded"; vault shown 0. (Reference e2e revoke tx: `5c04503aa10c5b335664064f59a3e1d51f55d0fdb243c3c25b44dc769878640f`, reject `PolicyRevoked #9`.)
- **Narration:** "Revoke is permanent and refunds whatever remains in the vault to the owner. Every future spend is rejected with policy-revoked."
- **Note:** if you don't want to revoke Scout on camera (because you want it for another shot), pause/cancel only in the recording and point at the revoke button; don't fake the result.

### 2:15–2:35 — Activity and proof

- **Action:** click **Activity**.
- **Screen:** summary cards (Confirmed, Rejected, Chain volume, On-chain totals), filter chips All/Confirmed/Rejected/Purchases/Subscriptions, list of confirmed rows with Stellar Expert links and rejected rows with `error #code`.
- **Action:** click **Rejected** filter; then click one tx link to open Stellar Expert testnet if network allows (or show the contract page in the second tab).
- **Narration:** "Every approved action has a real testnet transaction hash on Stellar Expert. Every blocked attempt has the contract's error code — both are recorded in this session."
- **Fallback if explorer loads slowly:** stay on Activity and read the tx hash/rejection list; cut to the pre-opened contract page.

### 2:35–2:55 — Close with contracts, tests, links

- **Action:** click **About & contracts** in the desktop sidebar (mobile: tap **About** in the bottom nav). Show contract IDs, network, 24-error table briefly, and the repo/test facts.
- **Screen / lower third:**
  - Guardrail: `CBXDUQIFG7MUQ3B7ZKI7WEHHYKNAH7DPE5XDOMHJIAS5SV4W5N5LPIBL`
  - TUSD: `CBHJCT32QTBFTCW7MMUV4UYRHFYYWCFRVTXPGR3FFY6X2W3SGFMJOGYQ`
  - Repo: `https://github.com/eleven-smg/guardrail` (branch `orbit/guardrail-v1`)
  - Tests: 47 contract + 115 SDK + 27 server; e2e 9/9 beats, 17 confirmed txs, 7 rejected simulations.
- **Narration:** "Everything is on Stellar Testnet with published contract IDs, a 47-test Rust contract, a TypeScript SDK, a tested backend, and an end-to-end testnet run. Guardrail: set the rules once, money follows them. Testnet only — no real funds."
- **End card caption:** "Testnet only · TUSD is a demo token · Docs in README, SUBMISSION, docs/FEATURE-GUIDE.md."

## Expected hashes quick reference (recorded evidence, not hard-coded into the live app)

| Beat | Action | Hash / result |
|---|---|---|
| Smoke | create_policy | `336ae6a60a39cbabaaf712a69f5708e926343242a60946e5fadf358ded003b96` |
| Smoke | spend allowed | `22176fd24a4a12e1cd3b61960ac869bd9efce093d4cff30caab20216135c32ff` |
| Smoke | charge | `c1f9edeffe968e1d0ea30df3cf7bfdf46539eeb939fb49d64c909c25b2e710ff` |
| E2E beat 2 | allowed spend | `5abdd8879c34303c8f0ce25a3e22b40d6c547b321dbd367bce7ced0f25901486` |
| E2E beat 3 | over per-tx cap | `OverPerTxCap (#11)` simulation reject |
| E2E beat 4 | non-allowlisted | `MerchantNotAllowed (#13)` simulation reject |
| E2E beat 5 | pause / reject / resume | pause `8f416d932b5d2dcf93215976e891061d3db87ee4362c9b4727b5d5b2d1bc3726`, `PolicyPaused (#8)`, resume `d7a273bc99d9adaf2c9182e50aacc99c2e74b4746586bbb86b65d2ef6ca73c0a` |
| E2E beat 6 | plan / subscribe / charge / not due | plan `8d0fb9d696534220fd08245d7b917aea1f6ec08de9147fc198025f8d71bfce78`, subscribe `55875e2d6a14ff0c346764c8a7a6dc21ca2581a56b2b9c2f82fdfb8199a01c99`, charge `d8e52f1c24deda0832d5588156a4fdab06adda03f7930d2bb805b8459358ebbd`, `NotDue (#19)` |
| E2E beat 7 | subscription pause/resume/cancel | pause `a256cf62119390306471280dd7988d686b6cb590548b0173b19249575c5aefbb`, resume `bfc2636e5fa4e43cd15c4866fc42474eea257b30a093e380bd12f9ac335172ee`, cancel `777cdd87e7716f07f33960738ca982410167c0c75cf6fa7de6df4c5847f5dc8e`; `SubscriptionPaused (#18)`, `SubscriptionInactive (#17)` |
| E2E beat 8 | revoke + reject | revoke `5c04503aa10c5b335664064f59a3e1d51f55d0fdb243c3c25b44dc769878640f`, `PolicyRevoked (#9)` |

Full evidence: `deployments/e2e-result.json` and `deployments/smoke-result.json`.

## Fallback captions / b-roll if something fails on the recording day

- Friendbot rate-limited: "Stellar Testnet Friendbot is rate-limited; the demo resumes an existing seeded session instead." Show **Continue with Judge Mode** then the dashboard.
- RPC slow/timeouts: hold on a loaded screen; caption "Stellar Testnet RPC is retrying — every number shown is read live from the contracts." Do not fabricate transactions.
- Explorer link slow: show the Activity row and hash instead; caption "tx hash links to Stellar Expert testnet."
- Wallet/key issue: use **About & contracts → Reset demo / clear browser keys**, then retry Judge Mode; if still failing, record against a previously seeded profile and note it.
- No second device: keep the click list on a notepad; the script timings are guidelines, not hard cuts.

## Recording checklist

Status: the recorded video is committed at the repo root as **`demo-video.mp4`** (104.588 s, 1920×1080, H.264 + AAC, 11 narrated scenes; verified with ffprobe and frame inspection; see `DONE.md`). The recording items below are retained as the production checklist; the **DoraHacks upload is done and verified** — BUIDL 57891 uses https://cdn.jsdelivr.net/gh/eleven-smg/guardrail@55d17a8/demo-video.mp4 (verified 2027-01-01).

- [x] Fresh browser profile, 100% zoom, 1080p, notifications off
- [x] Local/hosted app running (recorded against https://glorybuilds.github.io/guardrail/)
- [x] Judge Mode completes with real testnet txs visible
- [x] Allowed purchase recorded with tx hash on screen
- [x] Over-per-tx cap (`#11`) and merchant-not-allowed (`#13`) rejections shown
- [x] Subscription charge + `NotDue #19` shown
- [x] Pause (`PolicyPaused #8`) and revoke + refund shown
- [x] Activity filters and Stellar Expert link shown
- [x] Contract IDs and repo URL readable in the end card
- [x] Audio levels checked; narration matches what is on screen (no invented hashes or under-60s claims)
- [x] Captions/subtitles burned in or uploaded (include fallback captions for any cut)
- [x] Video length under 3:00; 1080p MP4; filename `demo-video.mp4` (repo root)
- [x] Upload to DoraHacks BUIDL and confirm the `demo-video.mp4` link in `SUBMISSION.md` — **done 2027-01-01: BUIDL 57891, application 63648, status 4, video https://cdn.jsdelivr.net/gh/eleven-smg/guardrail@55d17a8/demo-video.mp4**
- [x] Keep `demo-video.mp4` at repo root (~4.8 MB); do not add more large binaries
