#!/usr/bin/env node
/**
 * Guardrail on-chain smoke test (Stellar Testnet).
 *
 * Reads identities from the repo-local `.stellar` config through the Stellar CLI
 * (secrets stay in memory and are never printed), then drives a real lifecycle:
 * faucet -> create_policy -> fund_policy -> allowed spend -> rejected spends ->
 * emergency pause + withdraw -> unpause -> create_plan -> subscribe -> charge ->
 * duplicate-charge rejection -> final on-chain state assertions.
 *
 * Usage (repo root):
 *   node scripts/smoke.mjs
 * Optional env:
 *   GUARDRAIL_CONTRACT_ID, TUSD_CONTRACT_ID, STELLAR_CONFIG_DIR, STELLAR_BIN,
 *   SMOKE_RESULT_PATH
 */
import { execFileSync } from 'node:child_process';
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
const NETWORK_PASSPHRASE = deployments.networkPassphrase;
const CONFIG_DIR = process.env.STELLAR_CONFIG_DIR || path.join(ROOT, '.stellar');
const STELLAR_BIN = process.env.STELLAR_BIN || 'C:\\Program Files (x86)\\Stellar CLI\\stellar.exe';
const RESULT_PATH = process.env.SMOKE_RESULT_PATH || path.join(ROOT, 'deployments/smoke-result.json');

const USDC = 10_000_000n; // 7 decimals
const PER_TX_CAP = 1n * USDC;
const PERIOD_CAP = 10n * USDC;
const FUND_AMOUNT = 10n * USDC;
const ALLOWED_SPEND = 1n * USDC;
const PAUSED_WITHDRAW = 1n * USDC;
const PLAN_PRICE = 5_000_000n; // 0.5 USDC, must stay <= per-tx cap
const WEEK = 7 * 86_400;
const DAY = 86_400;

const ERROR_NAMES = {
  1: 'NotAuthorized', 2: 'PolicyNotFound', 3: 'PlanNotFound', 4: 'SubscriptionNotFound',
  5: 'InvalidAmount', 6: 'InvalidCaps', 7: 'InvalidPeriod', 8: 'PolicyPaused',
  9: 'PolicyRevoked', 10: 'PolicyExpired', 11: 'OverPerTxCap', 12: 'OverPeriodCap',
  13: 'MerchantNotAllowed', 14: 'InsufficientBalance', 15: 'NotPolicyOwner',
  16: 'TokenMismatch', 17: 'SubscriptionInactive', 18: 'SubscriptionPaused',
  19: 'NotDue', 20: 'PlanInactive', 21: 'AlreadyRevoked', 22: 'NotSubscriber',
  23: 'ContractPaused', 24: 'AlreadySubscribed',
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (...args) => console.log(...args);
const server = new rpc.Server(RPC_URL);
const guardrail = new Contract(CONTRACT_ID);
const token = new Contract(TOKEN_ID);

function loadKeypair(name) {
  const secret = execFileSync(
    STELLAR_BIN,
    ['-q', '--config-dir', CONFIG_DIR, 'keys', 'secret', name],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  ).trim();
  const kp = Keypair.fromSecret(secret);
  if (!kp.publicKey().startsWith('G')) throw new Error(`Invalid identity ${name}`);
  return kp;
}

const keys = {
  deployer: loadKeypair('deployer'),
  fund1: loadKeypair('fund1'),
  fund2: loadKeypair('fund2'),
  fund3: loadKeypair('fund3'),
};
const addr = {
  deployer: keys.deployer.publicKey(),
  fund1: keys.fund1.publicKey(),
  fund2: keys.fund2.publicKey(),
  fund3: keys.fund3.publicKey(),
};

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

async function read(contract, method, args = [], sourceAddress = addr.deployer) {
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

async function send(contract, method, args, signer, record) {
  const label = record?.label || method;
  const tx = await prepare(contract, method, args, signer);
  tx.sign(signer);
  const result = await submit(tx, label);
  if (record?.txs) record.txs[label] = { hash: result.hash, ledger: result.ledger ?? null };
  log(`  ok ${label}: tx ${result.hash} (value ${formatValue(result.value)})`);
  await sleep(500);
  return result;
}

async function expectReject(contract, method, args, sourceAddress, expectedCode, record, label) {
  try {
    const prepared = await prepare(contract, method, args, { publicKey: () => sourceAddress });
    // Simulation said it would succeed: make the failure explicit.
    throw new Error(`${label} unexpectedly passed simulation (no ${ERROR_NAMES[expectedCode]} error)`);
  } catch (err) {
    if (!(err instanceof TxRejected)) throw err;
    if (err.info.code !== expectedCode) {
      throw new Error(`${label}: expected error #${expectedCode} ${ERROR_NAMES[expectedCode]}, got ${JSON.stringify(err.info)}`);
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

async function main() {
  const record = {
    executedAt: new Date().toISOString(),
    network: 'testnet',
    rpcUrl: RPC_URL,
    contractId: CONTRACT_ID,
    tokenId: TOKEN_ID,
    actors: { ...addr },
    txs: {},
    rejections: {},
    state: {},
  };

  log('=== Guardrail on-chain smoke test ===');
  log(`contract: ${CONTRACT_ID}`);
  log(`token:    ${TOKEN_ID}`);
  log(`rpc:      ${RPC_URL}`);

  // Read-only preflight: prove this is the rebuilt contract and show starting state.
  const version = await read(guardrail, 'version');
  assert(version === 'guardrail-1.0.0', `unexpected version ${version}`);
  record.version = version;
  const statsBefore = await read(guardrail, 'stats');
  record.state.before = statsBefore;
  log(`version:  ${version}`);
  log(`stats before: ${formatValue(statsBefore)}`);

  // Setup: faucet TUSD to the subject/owner accounts if empty.
  for (const [name, kp] of [['fund1', keys.fund1], ['fund2', keys.fund2]]) {
    const bal = await read(token, 'balance', [scv.addr(kp.publicKey())]);
    log(`${name} TUSD before: ${bal}`);
    if (bal < 2n * USDC) {
      await send(token, 'faucet', [scv.addr(kp.publicKey())], kp, { label: `faucet_${name}`, txs: record.txs });
      const after = await read(token, 'balance', [scv.addr(kp.publicKey())]);
      assert(after >= 2n * USDC, `${name} faucet balance too low: ${after}`);
    }
  }

  // 1. Policy lifecycle (owner = deployer, subject = fund1, merchant = fund2).
  log('1. create_policy');
  const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 30 * DAY);
  const created = await send(
    guardrail,
    'create_policy',
    [
      scv.addr(addr.deployer),
      scv.addr(addr.fund1),
      scv.addr(TOKEN_ID),
      scv.str('Guardrail Smoke Policy'),
      scv.i128(PER_TX_CAP),
      scv.i128(PERIOD_CAP),
      scv.u64(WEEK),
      scv.bool(false),
      scv.vecAddr([addr.fund2]),
      scv.u64(expiresAt),
    ],
    keys.deployer,
    { label: 'create_policy', txs: record.txs },
  );
  const policyId = BigInt(created.value);
  assert(policyId > 0n, 'create_policy returned no id');
  record.policyId = policyId.toString();

  log('2. fund_policy');
  const funded = await send(
    guardrail,
    'fund_policy',
    [scv.addr(addr.fund1), scv.u64(policyId), scv.i128(FUND_AMOUNT)],
    keys.fund1,
    { label: 'fund_policy', txs: record.txs },
  );
  assert(BigInt(funded.value) === FUND_AMOUNT, `fund balance ${funded.value}`);

  log('3. spend allowed (1 TUSD to allowlisted merchant fund2)');
  const spent = await send(
    guardrail,
    'spend',
    [scv.addr(addr.fund1), scv.u64(policyId), scv.addr(addr.fund2), scv.i128(ALLOWED_SPEND)],
    keys.fund1,
    { label: 'spend_allowed', txs: record.txs },
  );
  assert(BigInt(spent.value) === PERIOD_CAP - ALLOWED_SPEND, `remaining after spend ${spent.value}`);

  log('4. spend over per-tx cap must be rejected');
  await expectReject(
    guardrail,
    'spend',
    [scv.addr(addr.fund1), scv.u64(policyId), scv.addr(addr.fund2), scv.i128(PER_TX_CAP + 5_000_000n)],
    addr.fund1,
    11,
    record,
    'spend_over_per_tx_cap',
  );

  log('5. spend to non-allowlisted merchant must be rejected');
  await expectReject(
    guardrail,
    'spend',
    [scv.addr(addr.fund1), scv.u64(policyId), scv.addr(addr.fund3), scv.i128(5_000_000n)],
    addr.fund1,
    13,
    record,
    'spend_non_allowlisted_merchant',
  );

  log('6. set_paused(true)');
  await send(
    guardrail,
    'set_paused',
    [scv.addr(addr.deployer), scv.bool(true)],
    keys.deployer,
    { label: 'set_paused_true', txs: record.txs },
  );

  log('7. spend while paused must be rejected');
  await expectReject(
    guardrail,
    'spend',
    [scv.addr(addr.fund1), scv.u64(policyId), scv.addr(addr.fund2), scv.i128(5_000_000n)],
    addr.fund1,
    23,
    record,
    'spend_while_paused',
  );

  log('8. withdraw while paused must still work');
  const withdrawn = await send(
    guardrail,
    'withdraw',
    [scv.addr(addr.deployer), scv.u64(policyId), scv.i128(PAUSED_WITHDRAW)],
    keys.deployer,
    { label: 'withdraw_while_paused', txs: record.txs },
  );
  assert(BigInt(withdrawn.value) === FUND_AMOUNT - ALLOWED_SPEND - PAUSED_WITHDRAW, `balance after withdraw ${withdrawn.value}`);

  log('9. set_paused(false)');
  await send(
    guardrail,
    'set_paused',
    [scv.addr(addr.deployer), scv.bool(false)],
    keys.deployer,
    { label: 'set_paused_false', txs: record.txs },
  );

  // 2. Subscription lifecycle on the same policy vault.
  log('10. create_plan (merchant fund2, 0.5 TUSD/day)');
  const planRes = await send(
    guardrail,
    'create_plan',
    [scv.addr(addr.fund2), scv.addr(TOKEN_ID), scv.str('Guardrail Smoke Plan'), scv.i128(PLAN_PRICE), scv.u64(DAY)],
    keys.fund2,
    { label: 'create_plan', txs: record.txs },
  );
  const planId = BigInt(planRes.value);
  assert(planId > 0n, 'create_plan returned no id');
  record.planId = planId.toString();

  log('11. subscribe (subject fund1 opts in to plan)');
  const subRes = await send(
    guardrail,
    'subscribe',
    [scv.addr(addr.fund1), scv.u64(planId), scv.u64(policyId)],
    keys.fund1,
    { label: 'subscribe', txs: record.txs },
  );
  const subId = BigInt(subRes.value);
  assert(subId > 0n, 'subscribe returned no id');
  record.subscriptionId = subId.toString();

  log('12. charge (merchant fund2 pulls first 0.5 TUSD payment)');
  const charged = await send(
    guardrail,
    'charge',
    [scv.addr(addr.fund2), scv.u64(subId)],
    keys.fund2,
    { label: 'charge', txs: record.txs },
  );
  const expectedRemaining = PERIOD_CAP - ALLOWED_SPEND - PLAN_PRICE;
  assert(BigInt(charged.value) === expectedRemaining, `remaining after charge ${charged.value}`);

  log('13. immediate second charge must be rejected NotDue');
  await expectReject(
    guardrail,
    'charge',
    [scv.addr(addr.fund2), scv.u64(subId)],
    addr.fund2,
    19,
    record,
    'charge_not_due',
  );

  // Final on-chain state assertions.
  const statsAfter = await read(guardrail, 'stats');
  const policy = await read(guardrail, 'get_policy', [scv.u64(policyId)]);
  const subscription = await read(guardrail, 'get_subscription', [scv.u64(subId)]);
  const plan = await read(guardrail, 'get_plan', [scv.u64(planId)]);
  const fund1Token = await read(token, 'balance', [scv.addr(addr.fund1)]);
  const fund2Token = await read(token, 'balance', [scv.addr(addr.fund2)]);

  const expectedSpent = ALLOWED_SPEND + PLAN_PRICE;
  const expectedBalance = FUND_AMOUNT - ALLOWED_SPEND - PAUSED_WITHDRAW - PLAN_PRICE;
  assert(BigInt(policy.period_spent) === expectedSpent, `period_spent ${policy.period_spent}`);
  assert(BigInt(policy.total_spent) === expectedSpent, `total_spent ${policy.total_spent}`);
  assert(BigInt(policy.balance) === expectedBalance, `balance ${policy.balance}`);
  assert(Number(policy.spend_count) === 2, `spend_count ${policy.spend_count}`);
  assert(BigInt(subscription.amount) === PLAN_PRICE, `sub amount ${subscription.amount}`);
  assert(Number(subscription.charge_count) === 1, `charge_count ${subscription.charge_count}`);
  assert(BigInt(subscription.total_charged) === PLAN_PRICE, `total_charged ${subscription.total_charged}`);
  assert(BigInt(plan.price) === PLAN_PRICE, `plan price ${plan.price}`);
  assert(statsAfter.paused === false, 'contract left paused');

  record.state.after = {
    stats: statsAfter,
    policy: {
      id: policy.id.toString(),
      balance: policy.balance.toString(),
      period_spent: policy.period_spent.toString(),
      total_spent: policy.total_spent.toString(),
      spend_count: Number(policy.spend_count),
      allowlist: policy.allowlist,
    },
    plan: { id: plan.id.toString(), price: plan.price.toString(), period_seconds: String(plan.period_seconds) },
    subscription: {
      id: subscription.id.toString(),
      charge_count: Number(subscription.charge_count),
      total_charged: subscription.total_charged.toString(),
      active: subscription.active,
    },
    tokenBalances: { fund1: fund1Token.toString(), fund2: fund2Token.toString() },
  };

  const json = JSON.stringify(record, (_key, value) => (typeof value === 'bigint' ? value.toString() : value), 2);
  fs.writeFileSync(RESULT_PATH, `${json}\n`, 'utf8');
  log('');
  log('=== Smoke test passed ===');
  log(`policy #${policyId}, plan #${planId}, subscription #${subId}`);
  log(`txs recorded: ${Object.keys(record.txs).length}; rejections verified: ${Object.keys(record.rejections).length}`);
  log(`result written to ${path.relative(ROOT, RESULT_PATH)}`);
}

main().catch((err) => {
  console.error('\nSMOKE TEST FAILED:', err?.stack || err);
  process.exit(1);
});
