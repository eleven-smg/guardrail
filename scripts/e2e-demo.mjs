#!/usr/bin/env node
/**
 * Guardrail end-to-end demo (Stellar Testnet only).
 *
 * Creates fresh ephemeral testnet identities (funded via Friendbot), mints TUSD
 * to the parent wallet through the token faucet, then runs the full 9-beat demo
 * story against the real Guardrail + TUSD contracts from deployments/testnet.json:
 *
 *   1. create 3 policies + fund 3 vaults
 *   2. allowed purchase
 *   3. over-per-tx cap rejection
 *   4. non-allowlisted merchant rejection
 *   5. pause policy -> rejected spend -> resume policy
 *   6. publish plan -> subscribe -> charge -> duplicate charge rejected NotDue
 *   7. subscription pause -> resume -> cancel
 *   8. revoke policy -> rejected spend
 *   9. activity/state summary (stats + remaining allowance)
 *
 * Every accepted step submits a real transaction and prints its hash. Rejected
 * steps are simulation-only reverts (no state change, no tx hash) with the typed
 * contract error code, matching scripts/smoke.mjs. Secret keys are generated at
 * runtime in memory and are never printed or written to disk.
 *
 * Usage (repo root):
 *   node scripts/e2e-demo.mjs
 *   npm run e2e
 *
 * Optional env:
 *   GUARDRAIL_CONTRACT_ID, TUSD_CONTRACT_ID, STELLAR_RPC_URL, HORIZON_URL,
 *   FRIENDBOT_URL, E2E_RESULT_PATH
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const deployments = JSON.parse(fs.readFileSync(path.join(ROOT, 'deployments/testnet.json'), 'utf8'));

const CONTRACT_ID = process.env.GUARDRAIL_CONTRACT_ID || deployments.contracts.guardrail.id;
const TOKEN_ID = process.env.TUSD_CONTRACT_ID || deployments.contracts.tusd.id;
const RPC_URL = process.env.STELLAR_RPC_URL || deployments.rpcUrl;
const HORIZON_URL = process.env.HORIZON_URL || deployments.horizonUrl || 'https://horizon-testnet.stellar.org';
const FRIENDBOT_URL = process.env.FRIENDBOT_URL || deployments.friendbotUrl || 'https://friendbot.stellar.org';
const NETWORK_PASSPHRASE = deployments.networkPassphrase;
const RESULT_PATH = process.env.E2E_RESULT_PATH || path.join(ROOT, 'deployments/e2e-result.json');

const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';
if (deployments.network !== 'testnet') {
  throw new Error(`Refusing to run: deployments/testnet.json network is "${deployments.network}", expected "testnet".`);
}
if (NETWORK_PASSPHRASE !== TESTNET_PASSPHRASE) {
  throw new Error(`Refusing to run: unexpected network passphrase "${NETWORK_PASSPHRASE}".`);
}
if (!CONTRACT_ID || !TOKEN_ID) {
  throw new Error('Guardrail/TUSD contract id missing from deployments/testnet.json');
}

const USDC = 10_000_000n; // 7 decimals
const WEEK = 7 * 86_400;
const MONTH = 30 * 86_400;
const DAY = 86_400;

const WEEKLY_PER_TX = 10n * USDC;
const WEEKLY_PERIOD_CAP = 20n * USDC;
const WEEKLY_FUND = 40n * USDC;
const BOOKS_PER_TX = 15n * USDC;
const BOOKS_PERIOD_CAP = 25n * USDC;
const BOOKS_FUND = 25n * USDC;
const AGENT_PER_TX = 2n * USDC;
const AGENT_PERIOD_CAP = 20n * USDC;
const AGENT_FUND = 20n * USDC;
const TOTAL_FUNDING = WEEKLY_FUND + BOOKS_FUND + AGENT_FUND; // 85 USDC

const ALLOWED_SPEND = 4n * USDC;
const PLAN_PRICE = 5n * USDC; // must stay <= weekly per-tx cap
const TOTAL_VOLUME = ALLOWED_SPEND + PLAN_PRICE; // 9 USDC

const ERROR_NAMES = {
  1: 'NotAuthorized',
  2: 'PolicyNotFound',
  3: 'PlanNotFound',
  4: 'SubscriptionNotFound',
  5: 'InvalidAmount',
  6: 'InvalidCaps',
  7: 'InvalidPeriod',
  8: 'PolicyPaused',
  9: 'PolicyRevoked',
  10: 'PolicyExpired',
  11: 'OverPerTxCap',
  12: 'OverPeriodCap',
  13: 'MerchantNotAllowed',
  14: 'InsufficientBalance',
  15: 'NotPolicyOwner',
  16: 'TokenMismatch',
  17: 'SubscriptionInactive',
  18: 'SubscriptionPaused',
  19: 'NotDue',
  20: 'PlanInactive',
  21: 'AlreadyRevoked',
  22: 'NotSubscriber',
  23: 'ContractPaused',
  24: 'AlreadySubscribed',
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (...args) => console.log(...args);
const server = new rpc.Server(RPC_URL);
const guardrail = new Contract(CONTRACT_ID);
const token = new Contract(TOKEN_ID);

const scv = {
  addr: (g) => new Address(g).toScVal(),
  i128: (n) => nativeToScVal(BigInt(n), { type: 'i128' }),
  u64: (n) => nativeToScVal(BigInt(n), { type: 'u64' }),
  bool: (b) => nativeToScVal(b, { type: 'bool' }),
  str: (s) => nativeToScVal(s, { type: 'string' }),
  vecAddr: (gs) => xdr.ScVal.scvVec(gs.map((g) => new Address(g).toScVal())),
};

function native(val) {
  if (!val) return undefined;
  return scValToNative(val);
}

function contractError(raw) {
  const text = typeof raw === 'string' ? raw : JSON.stringify(raw);
  const m = /Error\(Contract,\s*#(\d+)\)/.exec(text) || /#(\d+)\)/.exec(text);
  const code = m ? Number(m[1]) : undefined;
  return {
    code,
    name: code ? ERROR_NAMES[code] || `ContractError${code}` : 'TransactionError',
    raw: text.length > 1200 ? `${text.slice(0, 1200)}...` : text,
  };
}

class TxRejected extends Error {
  constructor(method, raw) {
    const err = contractError(raw);
    super(`${method} rejected: ${err.name}${err.code ? ` (#${err.code})` : ''}`);
    this.info = err;
    this.method = method;
  }
}

async function retryRead(fn, label, attempts = 6) {
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      last = err;
      if (i < attempts - 1) await sleep(600 * 2 ** i);
    }
  }
  throw new Error(`${label} failed after ${attempts} attempts: ${last?.message || last}`);
}

async function accountExists(address) {
  try {
    const res = await fetch(`${HORIZON_URL}/accounts/${encodeURIComponent(address)}`);
    return res.ok;
  } catch {
    return false;
  }
}

async function fundWithFriendbot(address) {
  try {
    const res = await fetch(`${FRIENDBOT_URL}/?addr=${encodeURIComponent(address)}`);
    if (res.ok) return true;
    const text = await res.text();
    return /already|exist/i.test(text);
  } catch {
    return false;
  }
}

async function ensureFunded(address, name, attempts = 8) {
  if (await accountExists(address)) return;
  for (let i = 0; i < attempts; i++) {
    const ok = await fundWithFriendbot(address);
    if (ok && (await accountExists(address))) return;
    await sleep(1500 + i * 1200);
  }
  if (await accountExists(address)) return;
  throw new Error(
    `Friendbot could not fund ${name} (${address}). Testnet Friendbot may be rate limited — wait a few seconds and retry.`,
  );
}

async function sourceAccount(kp) {
  return retryRead(() => server.getAccount(kp.publicKey()), `getAccount(${kp.publicKey().slice(0, 6)}...)`);
}

async function simulateCall(contract, method, args, sourceAddress) {
  const account = await sourceAccount({ publicKey: () => sourceAddress });
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(contract.call(method, ...args))
    .setTimeout(180)
    .build();
  const sim = await retryRead(() => server.simulateTransaction(tx), `simulate(${method})`);
  if (rpc.Api.isSimulationError(sim)) throw new TxRejected(method, sim.error);
  return { tx, sim };
}

async function read(contract, method, args = [], sourceAddress) {
  const { sim } = await simulateCall(contract, method, args, sourceAddress);
  return native(sim.result?.retval);
}

async function prepare(contract, method, args, signer) {
  const account = await sourceAccount(signer);
  const op = contract.call(method, ...args);
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(op)
    .setTimeout(180)
    .build();
  const sim = await retryRead(() => server.simulateTransaction(tx), `simulate(${method})`);
  if (rpc.Api.isSimulationError(sim)) throw new TxRejected(method, sim.error);
  if (typeof rpc.assembleTransaction === 'function') {
    return rpc.assembleTransaction(tx, sim).build();
  }
  const fee = (BigInt(BASE_FEE) + BigInt(sim.minResourceFee ?? '0')).toString();
  return new TransactionBuilder(account, { fee, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(op)
    .setSorobanData(sim.transactionData.build())
    .setTimeout(180)
    .build();
}

async function submit(signed, label) {
  const sent = await retryRead(() => server.sendTransaction(signed), `send(${label})`, 3);
  if (sent.status === 'ERROR') {
    const raw = sent.errorResult?.toXDR?.('base64') || JSON.stringify(sent);
    throw new TxRejected(label, raw);
  }
  const started = Date.now();
  while (Date.now() - started < 90_000) {
    const res = await retryRead(() => server.getTransaction(sent.hash), `getTransaction(${label})`, 3);
    if (res.status === 'SUCCESS') {
      return { hash: sent.hash, value: native(res.returnValue), ledger: res.ledger };
    }
    if (res.status === 'FAILED') {
      const raw = res.resultXdr?.toXDR?.('base64') || JSON.stringify(res);
      throw new TxRejected(label, raw);
    }
    await sleep(1200);
  }
  throw new Error(`${label}: transaction ${sent.hash} not confirmed within 90s`);
}

async function send(contract, method, args, signer, label, record) {
  const tx = await prepare(contract, method, args, signer);
  tx.sign(signer);
  const result = await submit(tx, label);
  record.txs[label] = { hash: result.hash, ledger: result.ledger ?? null };
  log(`  ok ${label}: tx ${result.hash} (value ${formatValue(result.value)})`);
  await sleep(500);
  return result;
}

async function expectReject(contract, method, args, sourceAddress, expectedCode, record, label) {
  try {
    await prepare(contract, method, args, { publicKey: () => sourceAddress });
    throw new Error(`${label} unexpectedly passed simulation (no ${ERROR_NAMES[expectedCode]} error)`);
  } catch (err) {
    if (!(err instanceof TxRejected)) throw err;
    if (err.info.code !== expectedCode) {
      throw new Error(
        `${label}: expected error #${expectedCode} ${ERROR_NAMES[expectedCode]}, got ${JSON.stringify(err.info)}`,
      );
    }
    record.rejections[label] = {
      error: `${err.info.name} (#${err.info.code})`,
      code: err.info.code,
      name: err.info.name,
      simulatedOnly: true,
      raw: err.info.raw,
    };
    log(`  rejected ${label}: ${err.info.name} (#${err.info.code}) [simulation, no tx hash]`);
  }
}

function formatValue(v) {
  if (typeof v === 'bigint') return v.toString();
  if (v === undefined || v === null) return 'void';
  if (typeof v === 'object') return JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x));
  return String(v);
}

function assert(cond, message) {
  if (!cond) throw new Error(`Assertion failed: ${message}`);
}

function big(v) {
  return BigInt(v ?? 0);
}

function jsonStringify(value) {
  return JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? v.toString() : v), 2);
}

function serializePolicyStatus(s) {
  return {
    paused: Boolean(s.paused),
    revoked: Boolean(s.revoked),
    expired: Boolean(s.expired),
    perTxCap: big(s.per_tx_cap).toString(),
    periodCap: big(s.period_cap).toString(),
    periodSpent: big(s.period_spent).toString(),
    remainingPeriod: big(s.remaining_period).toString(),
    remainingTx: big(s.remaining_tx).toString(),
    balance: big(s.balance).toString(),
    periodEndsAt: Number(s.period_ends_at),
    expiresAt: Number(s.expires_at),
    spendCount: Number(s.spend_count),
  };
}

async function main() {
  // Fresh ephemeral actors — secrets stay in memory and are never logged.
  const keys = {
    parent: Keypair.random(),
    kid: Keypair.random(),
    agent: Keypair.random(),
    merchant: Keypair.random(),
    bookMerchant: Keypair.random(),
    corner: Keypair.random(),
  };
  const addr = Object.fromEntries(Object.entries(keys).map(([name, kp]) => [name, kp.publicKey()]));
  const readSource = deployments.admin || addr.parent;

  const record = {
    executedAt: new Date().toISOString(),
    network: 'testnet',
    rpcUrl: RPC_URL,
    contractId: CONTRACT_ID,
    tokenId: TOKEN_ID,
    actors: { ...addr },
    beats: [],
    txs: {},
    rejections: {},
    state: {},
    activity: [],
  };

  log('=== Guardrail e2e demo (Stellar Testnet) ===');
  log(`contract: ${CONTRACT_ID}`);
  log(`token:    ${TOKEN_ID}`);
  log(`rpc:      ${RPC_URL}`);
  log(`actors:   parent=${addr.parent.slice(0, 6)}... kid=${addr.kid.slice(0, 6)}... merchant=${addr.merchant.slice(0, 6)}...`);

  // Preflight: prove we are talking to the real testnet contracts.
  const version = await read(guardrail, 'version', [], readSource);
  assert(version === 'guardrail-1.0.0', `unexpected contract version ${version}`);
  record.version = version;
  const statsBefore = await read(guardrail, 'stats', [], readSource);
  record.state.before = { stats: statsBefore };
  log(`version:  ${version}`);
  log(`stats before: ${formatValue(statsBefore)}`);

  log('\nFunding 6 fresh testnet identities via Friendbot...');
  await Promise.all(Object.entries(keys).map(([name, kp]) => ensureFunded(kp.publicKey(), name)));
  log('  all 6 accounts funded');

  function startBeat(number, key, title) {
    const beat = { beat: number, key, title, status: 'in_progress', txs: [], rejections: [] };
    record.beats.push(beat);
    log(`\n[Beat ${number}] ${title}`);
    return beat;
  }

  function completeBeat(beat) {
    beat.status = 'passed';
  }

  async function tx(beat, label, contract, method, args, signer) {
    const res = await send(contract, method, args, signer, label, record);
    beat.txs.push(label);
    return res;
  }

  async function reject(beat, label, contract, method, args, sourceAddress, expectedCode) {
    await expectReject(contract, method, args, sourceAddress, expectedCode, record, label);
    record.rejections[label].beat = beat.beat;
    beat.rejections.push(label);
  }

  // ------------------------------------------------------------------ Beat 1
  const beat1 = startBeat(1, 'create_policies_fund_vaults', 'Create policies and fund vaults');
  const faucetRes = await tx(beat1, 'faucet_parent_tusd', token, 'faucet', [scv.addr(addr.parent)], keys.parent);
  const parentAfterFaucet = await read(token, 'balance', [scv.addr(addr.parent)], readSource);
  assert(parentAfterFaucet >= TOTAL_FUNDING + USDC, `parent TUSD faucet balance too low: ${parentAfterFaucet}`);
  log(`  parent TUSD after faucet: ${formatValue(parentAfterFaucet)} (faucet returned ${formatValue(faucetRes.value)})`);

  const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 30 * DAY);
  const agentExpiresAt = BigInt(Math.floor(Date.now() / 1000) + 60 * DAY);

  const weeklyPolicyRes = await tx(
    beat1,
    'create_policy_weekly',
    guardrail,
    'create_policy',
    [
      scv.addr(addr.parent),
      scv.addr(addr.kid),
      scv.addr(TOKEN_ID),
      scv.str('E2E — Maya weekly allowance'),
      scv.i128(WEEKLY_PER_TX),
      scv.i128(WEEKLY_PERIOD_CAP),
      scv.u64(WEEK),
      scv.bool(false),
      scv.vecAddr([addr.merchant]),
      scv.u64(expiresAt),
    ],
    keys.parent,
  );
  const weeklyPolicyId = BigInt(weeklyPolicyRes.value);
  assert(weeklyPolicyId > 0n, 'create_policy weekly returned no id');

  const booksPolicyRes = await tx(
    beat1,
    'create_policy_books',
    guardrail,
    'create_policy',
    [
      scv.addr(addr.parent),
      scv.addr(addr.kid),
      scv.addr(TOKEN_ID),
      scv.str('E2E — Maya book budget'),
      scv.i128(BOOKS_PER_TX),
      scv.i128(BOOKS_PERIOD_CAP),
      scv.u64(MONTH),
      scv.bool(false),
      scv.vecAddr([addr.merchant, addr.bookMerchant]),
      scv.u64(expiresAt),
    ],
    keys.parent,
  );
  const booksPolicyId = BigInt(booksPolicyRes.value);
  assert(booksPolicyId > 0n, 'create_policy books returned no id');

  const agentPolicyRes = await tx(
    beat1,
    'create_policy_agent',
    guardrail,
    'create_policy',
    [
      scv.addr(addr.parent),
      scv.addr(addr.agent),
      scv.addr(TOKEN_ID),
      scv.str('E2E — Scout API budget'),
      scv.i128(AGENT_PER_TX),
      scv.i128(AGENT_PERIOD_CAP),
      scv.u64(MONTH),
      scv.bool(true),
      scv.vecAddr([]),
      scv.u64(agentExpiresAt),
    ],
    keys.parent,
  );
  const agentPolicyId = BigInt(agentPolicyRes.value);
  assert(agentPolicyId > 0n, 'create_policy agent returned no id');
  record.policyIds = {
    weekly: weeklyPolicyId.toString(),
    books: booksPolicyId.toString(),
    agent: agentPolicyId.toString(),
  };

  const weeklyFundRes = await tx(
    beat1,
    'fund_policy_weekly',
    guardrail,
    'fund_policy',
    [scv.addr(addr.parent), scv.u64(weeklyPolicyId), scv.i128(WEEKLY_FUND)],
    keys.parent,
  );
  assert(big(weeklyFundRes.value) === WEEKLY_FUND, `weekly vault balance ${weeklyFundRes.value}`);

  const booksFundRes = await tx(
    beat1,
    'fund_policy_books',
    guardrail,
    'fund_policy',
    [scv.addr(addr.parent), scv.u64(booksPolicyId), scv.i128(BOOKS_FUND)],
    keys.parent,
  );
  assert(big(booksFundRes.value) === BOOKS_FUND, `books vault balance ${booksFundRes.value}`);

  const agentFundRes = await tx(
    beat1,
    'fund_policy_agent',
    guardrail,
    'fund_policy',
    [scv.addr(addr.parent), scv.u64(agentPolicyId), scv.i128(AGENT_FUND)],
    keys.parent,
  );
  assert(big(agentFundRes.value) === AGENT_FUND, `agent vault balance ${agentFundRes.value}`);

  const parentAfterFunding = await read(token, 'balance', [scv.addr(addr.parent)], readSource);
  assert(
    parentAfterFunding === parentAfterFaucet - TOTAL_FUNDING,
    `parent TUSD after funding ${parentAfterFunding}, expected ${parentAfterFaucet - TOTAL_FUNDING}`,
  );
  record.state.funding = {
    faucetBalance: parentAfterFaucet.toString(),
    afterFundingBalance: parentAfterFunding.toString(),
    vaults: {
      weekly: weeklyFundRes.value.toString(),
      books: booksFundRes.value.toString(),
      agent: agentFundRes.value.toString(),
    },
  };
  completeBeat(beat1);

  // ------------------------------------------------------------------ Beat 2
  const beat2 = startBeat(2, 'allowed_purchase', 'Allowed purchase within cap and allowlist');
  const spentRes = await tx(
    beat2,
    'spend_allowed',
    guardrail,
    'spend',
    [scv.addr(addr.kid), scv.u64(weeklyPolicyId), scv.addr(addr.merchant), scv.i128(ALLOWED_SPEND)],
    keys.kid,
  );
  assert(
    big(spentRes.value) === WEEKLY_PERIOD_CAP - ALLOWED_SPEND,
    `remaining after allowed spend ${spentRes.value}`,
  );
  const merchantAfterSpend = await read(token, 'balance', [scv.addr(addr.merchant)], readSource);
  assert(merchantAfterSpend === ALLOWED_SPEND, `merchant TUSD after allowed spend ${merchantAfterSpend}`);
  record.state.afterAllowedSpend = {
    remainingPeriod: big(spentRes.value).toString(),
    merchantBalance: merchantAfterSpend.toString(),
  };
  completeBeat(beat2);

  // ------------------------------------------------------------------ Beat 3
  const beat3 = startBeat(3, 'over_per_tx_cap_rejected', 'Over-per-tx cap rejection');
  await reject(
    beat3,
    'spend_over_per_tx_cap',
    guardrail,
    'spend',
    [
      scv.addr(addr.kid),
      scv.u64(weeklyPolicyId),
      scv.addr(addr.merchant),
      scv.i128(WEEKLY_PER_TX + 2n * USDC + 5_000_000n), // 12.5 USDC > 10 USDC cap
    ],
    addr.kid,
    11,
  );
  completeBeat(beat3);

  // ------------------------------------------------------------------ Beat 4
  const beat4 = startBeat(4, 'non_allowlisted_merchant_rejected', 'Non-allowlisted merchant rejection');
  await reject(
    beat4,
    'spend_non_allowlisted_merchant',
    guardrail,
    'spend',
    [scv.addr(addr.kid), scv.u64(weeklyPolicyId), scv.addr(addr.corner), scv.i128(1n * USDC)],
    addr.kid,
    13,
  );
  completeBeat(beat4);

  // ------------------------------------------------------------------ Beat 5
  const beat5 = startBeat(5, 'pause_resume_policy', 'Pause policy, reject spend, resume policy');
  await tx(beat5, 'pause_policy_weekly', guardrail, 'pause_policy', [scv.addr(addr.parent), scv.u64(weeklyPolicyId)], keys.parent);
  await reject(
    beat5,
    'spend_while_policy_paused',
    guardrail,
    'spend',
    [scv.addr(addr.kid), scv.u64(weeklyPolicyId), scv.addr(addr.merchant), scv.i128(1n * USDC)],
    addr.kid,
    8,
  );
  await tx(beat5, 'resume_policy_weekly', guardrail, 'resume_policy', [scv.addr(addr.parent), scv.u64(weeklyPolicyId)], keys.parent);
  const weeklyAfterResume = await read(guardrail, 'get_policy', [scv.u64(weeklyPolicyId)], readSource);
  assert(weeklyAfterResume.paused === false, 'weekly policy still paused after resume');
  assert(weeklyAfterResume.revoked === false, 'weekly policy unexpectedly revoked');
  const canSpendAfterResume = await read(
    guardrail,
    'can_spend',
    [scv.u64(weeklyPolicyId), scv.addr(addr.merchant), scv.i128(1n * USDC)],
    readSource,
  );
  assert(canSpendAfterResume === true, 'can_spend should be true after resume');
  completeBeat(beat5);

  // ------------------------------------------------------------------ Beat 6
  const beat6 = startBeat(6, 'subscription_charge_and_not_due', 'Publish plan, subscribe, charge, duplicate charge rejected NotDue');
  const planRes = await tx(
    beat6,
    'create_plan',
    guardrail,
    'create_plan',
    [scv.addr(addr.merchant), scv.addr(TOKEN_ID), scv.str('E2E DemoShop Pro'), scv.i128(PLAN_PRICE), scv.u64(DAY)],
    keys.merchant,
  );
  const planId = BigInt(planRes.value);
  assert(planId > 0n, 'create_plan returned no id');
  record.planId = planId.toString();

  const subRes = await tx(
    beat6,
    'subscribe',
    guardrail,
    'subscribe',
    [scv.addr(addr.kid), scv.u64(planId), scv.u64(weeklyPolicyId)],
    keys.kid,
  );
  const subId = BigInt(subRes.value);
  assert(subId > 0n, 'subscribe returned no id');
  record.subscriptionId = subId.toString();

  const dueBeforeCharge = await read(guardrail, 'is_due', [scv.u64(subId)], readSource);
  assert(dueBeforeCharge === true, 'new subscription should be due immediately');

  const chargedRes = await tx(beat6, 'charge_subscription', guardrail, 'charge', [scv.addr(addr.merchant), scv.u64(subId)], keys.merchant);
  const expectedRemainingAfterCharge = WEEKLY_PERIOD_CAP - ALLOWED_SPEND - PLAN_PRICE; // 11 USDC
  assert(
    big(chargedRes.value) === expectedRemainingAfterCharge,
    `remaining after charge ${chargedRes.value}, expected ${expectedRemainingAfterCharge}`,
  );

  const subAfterCharge = await read(guardrail, 'get_subscription', [scv.u64(subId)], readSource);
  assert(Number(subAfterCharge.charge_count) === 1, `charge_count ${subAfterCharge.charge_count}`);
  assert(big(subAfterCharge.total_charged) === PLAN_PRICE, `total_charged ${subAfterCharge.total_charged}`);
  assert(big(subAfterCharge.amount) === PLAN_PRICE, `subscription amount ${subAfterCharge.amount}`);
  assert(subAfterCharge.active === true, 'subscription should be active after charge');
  assert(subAfterCharge.paused === false, 'subscription should not be paused after charge');
  assert(
    Number(subAfterCharge.next_charge_at) > Number(subAfterCharge.last_charged_at),
    'next_charge_at should be after last_charged_at',
  );

  const dueAfterCharge = await read(guardrail, 'is_due', [scv.u64(subId)], readSource);
  assert(dueAfterCharge === false, 'subscription should not be due immediately after charge');

  await reject(
    beat6,
    'charge_not_due',
    guardrail,
    'charge',
    [scv.addr(addr.merchant), scv.u64(subId)],
    addr.merchant,
    19,
  );

  const planAfterCharge = await read(guardrail, 'get_plan', [scv.u64(planId)], readSource);
  assert(planAfterCharge.active === true, 'plan should be active');
  assert(Number(planAfterCharge.subscriber_count) === 1, `plan subscriber_count ${planAfterCharge.subscriber_count}`);
  assert(big(planAfterCharge.price) === PLAN_PRICE, `plan price ${planAfterCharge.price}`);

  const weeklyAfterCharge = await read(guardrail, 'get_policy', [scv.u64(weeklyPolicyId)], readSource);
  assert(big(weeklyAfterCharge.period_spent) === TOTAL_VOLUME, `weekly period_spent ${weeklyAfterCharge.period_spent}`);
  assert(big(weeklyAfterCharge.total_spent) === TOTAL_VOLUME, `weekly total_spent ${weeklyAfterCharge.total_spent}`);
  assert(Number(weeklyAfterCharge.spend_count) === 2, `weekly spend_count ${weeklyAfterCharge.spend_count}`);
  assert(
    big(weeklyAfterCharge.balance) === WEEKLY_FUND - TOTAL_VOLUME,
    `weekly balance ${weeklyAfterCharge.balance}`,
  );
  completeBeat(beat6);

  // ------------------------------------------------------------------ Beat 7
  const beat7 = startBeat(7, 'subscription_pause_resume_cancel', 'Pause, resume and cancel subscription');
  await tx(beat7, 'pause_subscription', guardrail, 'pause_subscription', [scv.addr(addr.kid), scv.u64(subId)], keys.kid);
  const subPaused = await read(guardrail, 'get_subscription', [scv.u64(subId)], readSource);
  assert(subPaused.paused === true, 'subscription should be paused');
  assert(subPaused.active === true, 'paused subscription should still be active');
  const dueWhilePaused = await read(guardrail, 'is_due', [scv.u64(subId)], readSource);
  assert(dueWhilePaused === false, 'paused subscription should not be due');
  await reject(
    beat7,
    'charge_while_subscription_paused',
    guardrail,
    'charge',
    [scv.addr(addr.merchant), scv.u64(subId)],
    addr.merchant,
    18,
  );

  await tx(beat7, 'resume_subscription', guardrail, 'resume_subscription', [scv.addr(addr.kid), scv.u64(subId)], keys.kid);
  const subResumed = await read(guardrail, 'get_subscription', [scv.u64(subId)], readSource);
  assert(subResumed.paused === false, 'subscription should be resumed');
  assert(subResumed.active === true, 'resumed subscription should still be active');

  await tx(beat7, 'cancel_subscription', guardrail, 'cancel_subscription', [scv.addr(addr.kid), scv.u64(subId)], keys.kid);
  const subCancelled = await read(guardrail, 'get_subscription', [scv.u64(subId)], readSource);
  assert(subCancelled.active === false, 'subscription should be inactive after cancel');
  assert(subCancelled.paused === false, 'cancelled subscription should not be paused');
  const dueAfterCancel = await read(guardrail, 'is_due', [scv.u64(subId)], readSource);
  assert(dueAfterCancel === false, 'cancelled subscription should not be due');
  await reject(
    beat7,
    'charge_after_subscription_cancelled',
    guardrail,
    'charge',
    [scv.addr(addr.merchant), scv.u64(subId)],
    addr.merchant,
    17,
  );
  completeBeat(beat7);

  // ------------------------------------------------------------------ Beat 8
  const beat8 = startBeat(8, 'revoke_policy_rejected_spend', 'Revoke policy (refund vault) and reject spend');
  const parentBeforeRevoke = await read(token, 'balance', [scv.addr(addr.parent)], readSource);
  const revokedRes = await tx(
    beat8,
    'revoke_policy_agent',
    guardrail,
    'revoke_policy',
    [scv.addr(addr.parent), scv.u64(agentPolicyId)],
    keys.parent,
  );
  assert(big(revokedRes.value) === AGENT_FUND, `revoke refund ${revokedRes.value}, expected ${AGENT_FUND}`);
  const agentPolicyAfterRevoke = await read(guardrail, 'get_policy', [scv.u64(agentPolicyId)], readSource);
  assert(agentPolicyAfterRevoke.revoked === true, 'agent policy should be revoked');
  assert(agentPolicyAfterRevoke.paused === true, 'revoked policy should be paused');
  assert(big(agentPolicyAfterRevoke.balance) === 0n, `revoked policy balance ${agentPolicyAfterRevoke.balance}`);
  const parentAfterRevoke = await read(token, 'balance', [scv.addr(addr.parent)], readSource);
  assert(
    parentAfterRevoke === parentBeforeRevoke + AGENT_FUND,
    `parent TUSD after revoke ${parentAfterRevoke}, expected ${parentBeforeRevoke + AGENT_FUND}`,
  );
  await reject(
    beat8,
    'spend_after_policy_revoked',
    guardrail,
    'spend',
    [scv.addr(addr.agent), scv.u64(agentPolicyId), scv.addr(addr.merchant), scv.i128(1n * USDC)],
    addr.agent,
    9,
  );
  completeBeat(beat8);

  // ------------------------------------------------------------------ Beat 9
  const beat9 = startBeat(9, 'activity_state_summary', 'Activity and state summary (stats + remaining allowance)');
  const statsAfter = await read(guardrail, 'stats', [], readSource);
  const weeklyStatusRaw = await read(guardrail, 'policy_status', [scv.u64(weeklyPolicyId)], readSource);
  const booksStatusRaw = await read(guardrail, 'policy_status', [scv.u64(booksPolicyId)], readSource);
  const agentStatusRaw = await read(guardrail, 'policy_status', [scv.u64(agentPolicyId)], readSource);
  const planFinal = await read(guardrail, 'get_plan', [scv.u64(planId)], readSource);
  const subFinal = await read(guardrail, 'get_subscription', [scv.u64(subId)], readSource);
  const policiesList = await read(guardrail, 'list_policies', [scv.addr(addr.parent)], readSource);
  const plansList = await read(guardrail, 'list_plans', [scv.addr(addr.merchant)], readSource);
  const subsList = await read(guardrail, 'list_subscriptions', [scv.addr(addr.kid)], readSource);

  const tokenBalances = {};
  for (const name of Object.keys(addr)) {
    tokenBalances[name] = big(await read(token, 'balance', [scv.addr(addr[name])], readSource));
  }

  const weeklyStatus = serializePolicyStatus(weeklyStatusRaw);
  const booksStatus = serializePolicyStatus(booksStatusRaw);
  const agentStatus = serializePolicyStatus(agentStatusRaw);

  // Global stats deltas may include concurrent testnet traffic, so assert at least our own increments.
  assert(statsAfter.paused === false, 'contract left paused');
  const statsDelta = {
    policies: big(statsAfter.policies) - big(statsBefore.policies),
    plans: big(statsAfter.plans) - big(statsBefore.plans),
    subscriptions: big(statsAfter.subscriptions) - big(statsBefore.subscriptions),
    volume: big(statsAfter.volume) - big(statsBefore.volume),
  };
  assert(statsDelta.policies >= 3n, `policies delta ${statsDelta.policies}`);
  assert(statsDelta.plans >= 1n, `plans delta ${statsDelta.plans}`);
  assert(statsDelta.subscriptions >= 1n, `subscriptions delta ${statsDelta.subscriptions}`);
  assert(statsDelta.volume >= TOTAL_VOLUME, `volume delta ${statsDelta.volume}`);

  // Indexes for our ephemeral actors must contain exactly our resources.
  const policyIdsList = (policiesList ?? []).map((p) => String(p.id)).sort();
  const expectedPolicyIds = [weeklyPolicyId, booksPolicyId, agentPolicyId].map(String).sort();
  assert(
    JSON.stringify(policyIdsList) === JSON.stringify(expectedPolicyIds),
    `parent policy index ${policyIdsList.join(',')} != ${expectedPolicyIds.join(',')}`,
  );
  assert((plansList ?? []).length === 1 && String(plansList[0].id) === String(planId), 'merchant plan index mismatch');
  assert(
    (subsList ?? []).length === 1 && String(subsList[0].id) === String(subId),
    'kid subscription index mismatch',
  );

  // Weekly allowance: 40 funded - 4 purchase - 5 subscription charge = 31 vault balance, 11 remaining this period.
  assert(weeklyStatus.paused === false && weeklyStatus.revoked === false, 'weekly policy not active');
  assert(BigInt(weeklyStatus.perTxCap) === WEEKLY_PER_TX, `weekly perTxCap ${weeklyStatus.perTxCap}`);
  assert(BigInt(weeklyStatus.periodCap) === WEEKLY_PERIOD_CAP, `weekly periodCap ${weeklyStatus.periodCap}`);
  assert(BigInt(weeklyStatus.periodSpent) === TOTAL_VOLUME, `weekly periodSpent ${weeklyStatus.periodSpent}`);
  assert(BigInt(weeklyStatus.remainingPeriod) === WEEKLY_PERIOD_CAP - TOTAL_VOLUME, `weekly remainingPeriod ${weeklyStatus.remainingPeriod}`);
  assert(BigInt(weeklyStatus.remainingTx) === WEEKLY_PER_TX, `weekly remainingTx ${weeklyStatus.remainingTx}`);
  assert(BigInt(weeklyStatus.balance) === WEEKLY_FUND - TOTAL_VOLUME, `weekly balance ${weeklyStatus.balance}`);
  assert(Number(weeklyStatus.spendCount) === 2, `weekly spendCount ${weeklyStatus.spendCount}`);

  // Books allowance untouched.
  assert(booksStatus.paused === false && booksStatus.revoked === false, 'books policy not active');
  assert(BigInt(booksStatus.periodSpent) === 0n, `books periodSpent ${booksStatus.periodSpent}`);
  assert(BigInt(booksStatus.remainingPeriod) === BOOKS_PERIOD_CAP, `books remainingPeriod ${booksStatus.remainingPeriod}`);
  assert(BigInt(booksStatus.remainingTx) === BOOKS_PER_TX, `books remainingTx ${booksStatus.remainingTx}`);
  assert(BigInt(booksStatus.balance) === BOOKS_FUND, `books balance ${booksStatus.balance}`);

  // Agent policy revoked and refunded.
  assert(agentStatus.revoked === true && agentStatus.paused === true, 'agent policy not revoked');
  assert(BigInt(agentStatus.balance) === 0n, `agent balance ${agentStatus.balance}`);
  assert(BigInt(agentStatus.remainingTx) === 0n, `agent remainingTx ${agentStatus.remainingTx}`);

  // Plan + cancelled subscription.
  assert(planFinal.active === true && Number(planFinal.subscriber_count) === 1, 'plan final state mismatch');
  assert(big(planFinal.price) === PLAN_PRICE, `plan price ${planFinal.price}`);
  assert(subFinal.active === false && subFinal.paused === false, 'subscription should be cancelled');
  assert(Number(subFinal.charge_count) === 1, `subscription charge_count ${subFinal.charge_count}`);
  assert(big(subFinal.total_charged) === PLAN_PRICE, `subscription total_charged ${subFinal.total_charged}`);
  assert(big(subFinal.amount) === PLAN_PRICE, `subscription amount ${subFinal.amount}`);

  // Ephemeral-actor TUSD balances + conservation check.
  const expectedParentFinal = parentAfterFaucet - TOTAL_FUNDING + AGENT_FUND; // 10,000 - 85 + 20 = 9,935
  assert(tokenBalances.parent === expectedParentFinal, `parent final balance ${tokenBalances.parent}`);
  assert(tokenBalances.kid === 0n, `kid balance ${tokenBalances.kid}`);
  assert(tokenBalances.agent === 0n, `agent balance ${tokenBalances.agent}`);
  assert(tokenBalances.merchant === TOTAL_VOLUME, `merchant balance ${tokenBalances.merchant}`);
  assert(tokenBalances.bookMerchant === 0n, `bookMerchant balance ${tokenBalances.bookMerchant}`);
  assert(tokenBalances.corner === 0n, `corner balance ${tokenBalances.corner}`);

  const vaultTotal =
    BigInt(weeklyStatus.balance) + BigInt(booksStatus.balance) + BigInt(agentStatus.balance);
  const conserved =
    tokenBalances.parent +
    tokenBalances.kid +
    tokenBalances.agent +
    tokenBalances.merchant +
    tokenBalances.bookMerchant +
    tokenBalances.corner +
    vaultTotal;
  assert(conserved === parentAfterFaucet, `TUSD conservation failed: ${conserved} != ${parentAfterFaucet}`);

  // Activity timeline built from the real recorded txs and simulation-only rejections.
  record.activity = [];
  for (const beat of record.beats) {
    for (const label of beat.txs) {
      record.activity.push({
        beat: beat.beat,
        beatKey: beat.key,
        action: label,
        status: 'confirmed',
        txHash: record.txs[label].hash,
        ledger: record.txs[label].ledger,
      });
    }
    for (const label of beat.rejections) {
      record.activity.push({
        beat: beat.beat,
        beatKey: beat.key,
        action: label,
        status: 'rejected',
        error: record.rejections[label].error,
        code: record.rejections[label].code,
        simulatedOnly: true,
      });
    }
  }

  record.state.after = {
    stats: {
      policies: big(statsAfter.policies).toString(),
      plans: big(statsAfter.plans).toString(),
      subscriptions: big(statsAfter.subscriptions).toString(),
      volume: big(statsAfter.volume).toString(),
      paused: Boolean(statsAfter.paused),
    },
    statsDelta: {
      policies: statsDelta.policies.toString(),
      plans: statsDelta.plans.toString(),
      subscriptions: statsDelta.subscriptions.toString(),
      volume: statsDelta.volume.toString(),
    },
    policies: {
      weekly: { id: weeklyPolicyId.toString(), status: weeklyStatus },
      books: { id: booksPolicyId.toString(), status: booksStatus },
      agent: { id: agentPolicyId.toString(), status: agentStatus },
    },
    allowance: {
      weekly: {
        remainingPeriod: weeklyStatus.remainingPeriod,
        remainingTx: weeklyStatus.remainingTx,
        vaultBalance: weeklyStatus.balance,
        periodSpent: weeklyStatus.periodSpent,
      },
      books: {
        remainingPeriod: booksStatus.remainingPeriod,
        remainingTx: booksStatus.remainingTx,
        vaultBalance: booksStatus.balance,
        periodSpent: booksStatus.periodSpent,
      },
      agent: {
        remainingPeriod: agentStatus.remainingPeriod,
        remainingTx: agentStatus.remainingTx,
        vaultBalance: agentStatus.balance,
        periodSpent: agentStatus.periodSpent,
      },
    },
    plan: {
      id: planId.toString(),
      name: String(planFinal.name),
      price: big(planFinal.price).toString(),
      periodSeconds: Number(planFinal.period_seconds),
      active: Boolean(planFinal.active),
      subscriberCount: Number(planFinal.subscriber_count),
    },
    subscription: {
      id: subId.toString(),
      planId: String(subFinal.plan_id),
      policyId: String(subFinal.policy_id),
      subscriber: String(subFinal.subscriber),
      merchant: String(subFinal.merchant),
      amount: big(subFinal.amount).toString(),
      active: Boolean(subFinal.active),
      paused: Boolean(subFinal.paused),
      chargeCount: Number(subFinal.charge_count),
      totalCharged: big(subFinal.total_charged).toString(),
      lastChargedAt: Number(subFinal.last_charged_at),
      nextChargeAt: Number(subFinal.next_charge_at),
    },
    tokenBalances: Object.fromEntries(Object.entries(tokenBalances).map(([k, v]) => [k, v.toString()])),
    vaultTotal: vaultTotal.toString(),
    indexes: {
      policies: policyIdsList,
      plans: (plansList ?? []).map((p) => String(p.id)),
      subscriptions: (subsList ?? []).map((s) => String(s.id)),
    },
  };

  completeBeat(beat9);

  // Final summary
  const json = jsonStringify(record);
  fs.mkdirSync(path.dirname(RESULT_PATH), { recursive: true });
  fs.writeFileSync(RESULT_PATH, `${json}\n`, 'utf8');

  log('');
  log('=== E2E demo passed ===');
  log(`policies: weekly #${weeklyPolicyId}, books #${booksPolicyId}, agent #${agentPolicyId}`);
  log(`plan #${planId}, subscription #${subId}`);
  log(`txs confirmed: ${Object.keys(record.txs).length}; rejections verified: ${Object.keys(record.rejections).length}`);
  log(`weekly allowance remaining: ${formatValue(big(weeklyStatus.remainingPeriod))} stroops (${Number(weeklyStatus.remainingPeriod) / 1e7} TUSD), vault ${Number(weeklyStatus.balance) / 1e7} TUSD`);
  log(`result written to ${path.relative(ROOT, RESULT_PATH)}`);
  log('');
  log('=== Final JSON summary ===');
  log(json);
}

main().catch((err) => {
  console.error('\nE2E DEMO FAILED:', err?.stack || err);
  process.exit(1);
});
