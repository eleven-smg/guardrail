#!/usr/bin/env node
/**
 * Guardrail — one-command judge verification (P8-T1).
 *
 * Checks local deployment records, result files, app config and wasm artifact,
 * then (unless --offline) verifies the live Stellar Testnet deployment through
 * read-only RPC calls. No transactions are signed or submitted; no secrets are
 * read or printed.
 *
 * Usage (repo root):
 *   node scripts/verify.mjs
 *   node scripts/verify.mjs --offline
 *   npm run verify
 *
 * Environment:
 *   GUARDRAIL_RPC_URL   override RPC endpoint (default: deployments/testnet.json rpcUrl)
 *
 * Exit code: 0 if no check FAILed (WARN/SKIP are allowed), 1 otherwise.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  BASE_FEE,
  Contract,
  TransactionBuilder,
  rpc,
  scValToNative,
} from '@stellar/stellar-sdk';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));

if (args.has('--help') || args.has('-h')) {
  console.log(`Guardrail verification

Usage:
  node scripts/verify.mjs [--offline]

Options:
  --offline   Skip live network checks (RPC + app URL); local checks still run.
  --help      Show this help.

Environment:
  GUARDRAIL_RPC_URL  Override the Stellar RPC URL.
`);
  process.exit(0);
}

const unknown = [...args].filter((a) => a !== '--offline');
if (unknown.length) {
  console.error(`Unknown argument(s): ${unknown.join(', ')}\nRun with --help for usage.`);
  process.exit(2);
}

const OFFLINE = args.has('--offline');
const START = Date.now();
const GLOBAL_DEADLINE_MS = 45_000;
const PER_CALL_TIMEOUT_MS = 7_000;
const APP_URL = 'https://glorybuilds.github.io/guardrail/';
const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';
const HEX64 = /^[0-9a-f]{64}$/i;
const G_ADDR = /^G[A-Z2-7]{55}$/;
const C_ADDR = /^C[A-Z2-7]{55}$/;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------- result tracking

const results = [];

function record(status, name, detail = '') {
  results.push({ status, name, detail });
  const suffix = detail ? ` — ${detail}` : '';
  console.log(`[${status}] ${name}${suffix}`);
}

async function check(name, fn) {
  try {
    const out = await fn();
    if (out === undefined || out === null) {
      record('PASS', name, '');
    } else if (typeof out === 'string') {
      record('PASS', name, out);
    } else {
      record(out.status || 'PASS', name, out.detail || '');
    }
  } catch (err) {
    record('FAIL', name, err?.message || String(err));
  }
}

function readJson(relPath) {
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) throw new Error(`missing file ${relPath}`);
  try {
    return JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch (err) {
    throw new Error(`invalid JSON in ${relPath}: ${err.message}`);
  }
}

function fmtBig(v) {
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'number') return String(v);
  return JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x));
}

function sha256File(absPath) {
  const buf = fs.readFileSync(absPath);
  return {
    size: buf.length,
    hash: crypto.createHash('sha256').update(buf).digest('hex'),
  };
}

// ---------------------------------------------------------------- local state

let deployments;
let deploymentsError;
try {
  deployments = readJson('deployments/testnet.json');
} catch (err) {
  deploymentsError = err;
}

const RPC_URL =
  process.env.GUARDRAIL_RPC_URL || deployments?.rpcUrl || 'https://soroban-testnet.stellar.org';
const NETWORK_PASSPHRASE = deployments?.networkPassphrase || TESTNET_PASSPHRASE;
const ADMIN = deployments?.admin || deployments?.deployer || '';

console.log('=== Guardrail judge verification ===');
console.log(`mode: ${OFFLINE ? 'offline (network checks skipped)' : 'live testnet (read-only)'}`);
console.log(`root: ${ROOT}`);
console.log(`rpc:  ${RPC_URL}`);
console.log('');

// ---------------------------------------------------------------- 1. runtime

await check('runtime: Node.js and npm versions', () => {
  const node = process.versions.node;
  const major = Number(node.split('.')[0]);
  if (!Number.isFinite(major) || major < 20) {
    throw new Error(`Node.js v${node} is too old (need >= 20)`);
  }
  let npm = (process.env.npm_config_user_agent || '').match(/npm\/([^\s]+)/)?.[1] || '';
  if (!npm) {
    for (const cmd of ['npm --version', 'npm.cmd --version']) {
      try {
        npm = execSync(cmd, {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 10_000,
          shell: true,
        }).trim();
        if (npm) break;
      } catch {
        /* try next form; npm absence is not fatal for the verification */
      }
    }
  }
  return npm ? `node v${node}, npm v${npm}` : `node v${node} (npm not detected on PATH; run via npm scripts or install Node.js with npm)`;
});

// ---------------------------------------------------------------- 2. deployments record

await check('deployments/testnet.json parses and has required fields', () => {
  if (deploymentsError) throw deploymentsError;
  const d = deployments;
  const checks = [
    ['network == testnet', d.network === 'testnet'],
    ['networkPassphrase', typeof d.networkPassphrase === 'string' && d.networkPassphrase.length > 0],
    ['rpcUrl is https', typeof d.rpcUrl === 'string' && /^https:\/\//.test(d.rpcUrl)],
    ['admin is a G address', G_ADDR.test(d.admin || '')],
    ['deployer is a G address', G_ADDR.test(d.deployer || '')],
    ['contracts.guardrail.id is a C address', C_ADDR.test(d.contracts?.guardrail?.id || '')],
    ['contracts.tusd.id is a C address', C_ADDR.test(d.contracts?.tusd?.id || '')],
    ['contracts.guardrail.version', d.contracts?.guardrail?.version === 'guardrail-1.0.0'],
    ['contracts.guardrail.wasmHash is 64-hex', HEX64.test(d.contracts?.guardrail?.wasmHash || '')],
    [
      'contracts.guardrail.wasmSizeBytes is a positive integer',
      Number.isInteger(d.contracts?.guardrail?.wasmSizeBytes) && d.contracts.guardrail.wasmSizeBytes > 0,
    ],
    ['contracts.tusd.wasmHash is 64-hex', HEX64.test(d.contracts?.tusd?.wasmHash || '')],
    ['contracts.tusd.decimals == 7', d.contracts?.tusd?.decimals === 7],
  ];
  const failed = checks.filter(([, ok]) => !ok).map(([name]) => name);
  if (failed.length) throw new Error(`invalid or missing: ${failed.join(', ')}`);
  return `guardrail ${d.contracts.guardrail.id.slice(0, 8)}…, tusd ${d.contracts.tusd.id.slice(0, 8)}…, admin ${d.admin.slice(0, 8)}…`;
});

await check('deployments/testnet.json deploy tx hashes are 64-hex', () => {
  if (deploymentsError) throw deploymentsError;
  const hashes = {
    guardrail: deployments.contracts?.guardrail?.deployTx,
    tusd: deployments.contracts?.tusd?.deployTx,
  };
  const bad = Object.entries(hashes)
    .filter(([, h]) => !HEX64.test(h || ''))
    .map(([name]) => name);
  if (bad.length) throw new Error(`invalid deploy tx hash: ${bad.join(', ')}`);
  return `guardrail ${hashes.guardrail.slice(0, 12)}…, tusd ${hashes.tusd.slice(0, 12)}…`;
});

// ---------------------------------------------------------------- 3. result files

let smokeResult;
let smokeError;
try {
  smokeResult = readJson('deployments/smoke-result.json');
} catch (err) {
  smokeError = err;
}

await check('deployments/smoke-result.json has recorded txs and rejections', () => {
  if (smokeError) throw smokeError;
  const s = smokeResult;
  const txs = Object.entries(s.txs || {});
  if (txs.length < 5) throw new Error(`expected >= 5 recorded txs, found ${txs.length}`);
  const badTxs = txs
    .filter(([, v]) => !HEX64.test(v?.hash || ''))
    .map(([label]) => label);
  if (badTxs.length) throw new Error(`tx entries without 64-hex hash: ${badTxs.join(', ')}`);
  const rejections = Object.keys(s.rejections || {});
  if (rejections.length < 1) throw new Error('no recorded rejections');
  if (deployments && s.contractId && s.contractId !== deployments.contracts?.guardrail?.id) {
    throw new Error(
      `smoke-result contractId ${s.contractId} != deployments/testnet.json ${deployments.contracts?.guardrail?.id}`,
    );
  }
  if (deployments && s.tokenId && s.tokenId !== deployments.contracts?.tusd?.id) {
    throw new Error(
      `smoke-result tokenId ${s.tokenId} != deployments/testnet.json ${deployments.contracts?.tusd?.id}`,
    );
  }
  return `${txs.length} txs, ${rejections.length} rejections, version ${s.version ?? 'n/a'}`;
});

let e2eResult;
let e2eError;
try {
  e2eResult = readJson('deployments/e2e-result.json');
} catch (err) {
  e2eError = err;
}

await check('deployments/e2e-result.json has 9 passed beats and recorded txs', () => {
  if (e2eError) throw e2eError;
  const e = e2eResult;
  const beats = Array.isArray(e.beats) ? e.beats : [];
  if (beats.length < 9) throw new Error(`expected 9 beats, found ${beats.length}`);
  const notPassed = beats.filter((b) => b?.status !== 'passed').map((b) => b?.beat ?? b?.key);
  if (notPassed.length) throw new Error(`beats not passed: ${notPassed.join(', ')}`);
  const txs = Object.entries(e.txs || {});
  if (txs.length < 9) throw new Error(`expected >= 9 recorded txs, found ${txs.length}`);
  const badTxs = txs
    .filter(([, v]) => !HEX64.test(v?.hash || ''))
    .map(([label]) => label);
  if (badTxs.length) throw new Error(`tx entries without 64-hex hash: ${badTxs.join(', ')}`);
  if (deployments && e.contractId && e.contractId !== deployments.contracts?.guardrail?.id) {
    throw new Error(
      `e2e-result contractId ${e.contractId} != deployments/testnet.json ${deployments.contracts?.guardrail?.id}`,
    );
  }
  if (deployments && e.tokenId && e.tokenId !== deployments.contracts?.tusd?.id) {
    throw new Error(
      `e2e-result tokenId ${e.tokenId} != deployments/testnet.json ${deployments.contracts?.tusd?.id}`,
    );
  }
  const rejections = Object.keys(e.rejections || {});
  return `${beats.length} beats passed, ${txs.length} txs, ${rejections.length} rejections`;
});

// ---------------------------------------------------------------- 4. app config

await check('app/src/deployments.json matches deployments/testnet.json contract IDs', () => {
  if (deploymentsError) throw deploymentsError;
  const appDep = readJson('app/src/deployments.json');
  const pairs = [
    ['network', appDep.network, deployments.network],
    ['networkPassphrase', appDep.networkPassphrase, deployments.networkPassphrase],
    ['rpcUrl', appDep.rpcUrl, deployments.rpcUrl],
    ['contracts.guardrail.id', appDep.contracts?.guardrail?.id, deployments.contracts?.guardrail?.id],
    ['contracts.tusd.id', appDep.contracts?.tusd?.id, deployments.contracts?.tusd?.id],
    ['contracts.guardrail.wasmHash', appDep.contracts?.guardrail?.wasmHash, deployments.contracts?.guardrail?.wasmHash],
    ['contracts.guardrail.deployTx', appDep.contracts?.guardrail?.deployTx, deployments.contracts?.guardrail?.deployTx],
    ['contracts.tusd.wasmHash', appDep.contracts?.tusd?.wasmHash, deployments.contracts?.tusd?.wasmHash],
    ['contracts.tusd.deployTx', appDep.contracts?.tusd?.deployTx, deployments.contracts?.tusd?.deployTx],
  ];
  const mismatches = pairs
    .filter(([, a, b]) => a !== b)
    .map(([key, a, b]) => `${key} (app=${a ?? 'missing'} vs deployments=${b ?? 'missing'})`);
  if (mismatches.length) throw new Error(mismatches.join('; '));
  return 'guardrail.id, tusd.id, wasm hashes, deploy txs, network and RPC all match';
});

// ---------------------------------------------------------------- 5. wasm artifact

await check('contract wasm artifact matches deployments/testnet.json', () => {
  if (deploymentsError) throw deploymentsError;
  const expected = {
    hash: String(deployments.contracts?.guardrail?.wasmHash || '').toLowerCase(),
    size: deployments.contracts?.guardrail?.wasmSizeBytes,
  };
  // stellar contract build writes the optimized artifact under the contract
  // crate's target dir; a root `cargo build --workspace` artifact lives in
  // target/. Check both (plus a deployments copy) and require an exact match.
  const candidates = [
    'contracts/guardrail/target/wasm32v1-none/release/guardrail.wasm',
    'target/wasm32v1-none/release/guardrail.wasm',
    'deployments/guardrail.wasm',
  ];
  const present = candidates
    .map((rel) => ({ rel, abs: path.join(ROOT, rel) }))
    .filter((c) => fs.existsSync(c.abs));

  if (present.length === 0) {
    return {
      status: 'SKIP',
      detail: 'no built guardrail.wasm found (build with `stellar contract build` or `npm run build:wasm`)',
    };
  }

  const found = present.map((c) => ({ rel: c.rel, ...sha256File(c.abs) }));
  const match = found.find((f) => f.hash === expected.hash && f.size === expected.size);
  if (!match) {
    const detail = found
      .map((f) => `${f.rel}: ${f.size} bytes sha256 ${f.hash}`)
      .join('; ');
    throw new Error(
      `no artifact matches deployed wasm (${expected.size} bytes, sha256 ${expected.hash}); found: ${detail}`,
    );
  }
  const duplicates = found.filter((f) => f !== match && f.hash === match.hash && f.size === match.size);
  const differing = found.filter((f) => f.hash !== match.hash || f.size !== match.size);
  const notes = [];
  if (duplicates.length) notes.push(`also matches: ${duplicates.map((d) => d.rel).join(', ')}`);
  if (differing.length) {
    notes.push(
      `other artifacts differ: ${differing
        .map((o) => `${o.rel} (${o.size} bytes, sha256 ${o.hash.slice(0, 12)}…)`)
        .join(', ')}`,
    );
  }
  const suffix = notes.length ? `; ${notes.join('; ')}` : '';
  return `match at ${match.rel} (${match.size} bytes, sha256 ${match.hash.slice(0, 16)}…)${suffix}`;
});

// ---------------------------------------------------------------- 6. live RPC (read-only)

const server = new rpc.Server(RPC_URL);

async function withTimeout(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function withRetry(label, fn, attempts = 3) {
  let last;
  for (let i = 0; i < attempts; i++) {
    if (Date.now() - START > GLOBAL_DEADLINE_MS) {
      throw new Error(`${label}: verification deadline (${GLOBAL_DEADLINE_MS / 1000}s) exceeded`);
    }
    try {
      return await withTimeout(Promise.resolve().then(fn), PER_CALL_TIMEOUT_MS, label);
    } catch (err) {
      last = err;
      if (i < attempts - 1) await sleep(400 * 2 ** i);
    }
  }
  throw new Error(`${label} failed after ${attempts} attempts: ${last?.message || last}`);
}

function requireDeploymentForLive() {
  if (deploymentsError) throw deploymentsError;
  if (!ADMIN || !G_ADDR.test(ADMIN)) throw new Error('deployments/testnet.json has no valid admin/deployer G address');
  if (!C_ADDR.test(deployments.contracts?.guardrail?.id || '')) throw new Error('missing guardrail contract id');
  if (!C_ADDR.test(deployments.contracts?.tusd?.id || '')) throw new Error('missing tusd token id');
}

async function simulateRead(contractId, method, callArgs = []) {
  const contract = new Contract(contractId);
  const account = await withRetry(`getAccount(${ADMIN.slice(0, 6)}…)`, () => server.getAccount(ADMIN));
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(method, ...callArgs))
    .setTimeout(180)
    .build();
  const sim = await withRetry(`simulate ${method}()`, () => server.simulateTransaction(tx));
  if (rpc.Api.isSimulationError(sim)) throw new Error(`simulation error: ${sim.error}`);
  if (!sim.result?.retval) throw new Error(`simulation returned no value for ${method}()`);
  return scValToNative(sim.result.retval);
}

await check('live RPC: getHealth is healthy', async () => {
  if (OFFLINE) return { status: 'SKIP', detail: '--offline' };
  requireDeploymentForLive();
  const health = await withRetry('getHealth', () => server.getHealth());
  if (health?.status !== 'healthy') {
    throw new Error(`unexpected health status ${health?.status ?? 'undefined'}`);
  }
  return `status=healthy, latestLedger=${health.latestLedger ?? 'n/a'}`;
});

await check('live contract: version() returns guardrail-1.0.0', async () => {
  if (OFFLINE) return { status: 'SKIP', detail: '--offline' };
  requireDeploymentForLive();
  const version = await simulateRead(deployments.contracts.guardrail.id, 'version');
  if (version !== 'guardrail-1.0.0') {
    throw new Error(`version() returned ${JSON.stringify(version)}, expected "guardrail-1.0.0"`);
  }
  return `version() = "${version}"`;
});

await check('live contract: stats() returns a sane object', async () => {
  if (OFFLINE) return { status: 'SKIP', detail: '--offline' };
  requireDeploymentForLive();
  const stats = await simulateRead(deployments.contracts.guardrail.id, 'stats');
  if (!stats || typeof stats !== 'object' || Array.isArray(stats)) {
    throw new Error(`stats() returned ${fmtBig(stats)}`);
  }
  const required = ['policies', 'plans', 'subscriptions', 'volume', 'paused'];
  const missing = required.filter((k) => stats[k] === undefined || stats[k] === null);
  if (missing.length) throw new Error(`stats() missing fields: ${missing.join(', ')}`);
  if (typeof stats.paused !== 'boolean') {
    throw new Error(`stats().paused is ${typeof stats.paused}, expected boolean`);
  }
  for (const key of ['policies', 'plans', 'subscriptions', 'volume']) {
    let n;
    try {
      n = BigInt(stats[key]);
    } catch {
      throw new Error(`stats().${key} is not an integer: ${fmtBig(stats[key])}`);
    }
    if (n < 0n) throw new Error(`stats().${key} is negative: ${n}`);
  }
  return `policies=${fmtBig(stats.policies)}, plans=${fmtBig(stats.plans)}, subscriptions=${fmtBig(stats.subscriptions)}, volume=${fmtBig(stats.volume)}, paused=${stats.paused}`;
});

await check('live token: decimals() returns 7', async () => {
  if (OFFLINE) return { status: 'SKIP', detail: '--offline' };
  requireDeploymentForLive();
  const decimals = await simulateRead(deployments.contracts.tusd.id, 'decimals');
  if (Number(decimals) !== 7) {
    throw new Error(`decimals() returned ${fmtBig(decimals)}, expected 7`);
  }
  return 'decimals() = 7';
});

await check('live chain: recorded e2e tx hashes are SUCCESS', async () => {
  if (OFFLINE) return { status: 'SKIP', detail: '--offline' };
  requireDeploymentForLive();
  if (e2eError) throw e2eError;
  const txs = e2eResult.txs || {};
  const preferred = ['create_policy_weekly', 'spend_allowed', 'charge_subscription'];
  const labels = preferred.filter((label) => HEX64.test(txs[label]?.hash || ''));
  if (labels.length === 0) {
    labels.push(...Object.keys(txs).filter((label) => HEX64.test(txs[label]?.hash || '')).slice(0, 3));
  }
  if (labels.length === 0) throw new Error('e2e-result.json contains no recorded tx hashes');

  const verified = [];
  for (const label of labels) {
    const hash = txs[label].hash;
    const res = await withRetry(`getTransaction(${label})`, async () => {
      const tx = await server.getTransaction(hash);
      if (tx?.status !== 'SUCCESS') {
        throw new Error(`status=${tx?.status ?? 'undefined'} (hash ${hash})`);
      }
      return tx;
    });
    verified.push(`${label}@ledger ${res.ledger ?? '?'}`);
  }
  return `${verified.length}/${labels.length} SUCCESS: ${verified.join(', ')}`;
});

// ---------------------------------------------------------------- 7. app URL (WARN only)

await check('live app URL reachable (warning only)', async () => {
  if (OFFLINE) return { status: 'SKIP', detail: '--offline' };
  try {
    const res = await fetch(APP_URL, {
      redirect: 'follow',
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 200) return `HTTP 200 from ${APP_URL}`;
    return { status: 'WARN', detail: `HTTP ${res.status} from ${APP_URL} (not a verification failure)` };
  } catch (err) {
    return {
      status: 'WARN',
      detail: `could not reach ${APP_URL}: ${err?.message || err} (not a verification failure)`,
    };
  }
});

// ---------------------------------------------------------------- summary

const counts = { PASS: 0, FAIL: 0, WARN: 0, SKIP: 0 };
for (const r of results) counts[r.status] = (counts[r.status] || 0) + 1;
const elapsed = ((Date.now() - START) / 1000).toFixed(1);

console.log('');
console.log('=== Verification summary ===');
console.log(`PASS ${counts.PASS}  FAIL ${counts.FAIL}  WARN ${counts.WARN}  SKIP ${counts.SKIP}  (${elapsed}s)`);
if (counts.FAIL > 0) {
  console.log('RESULT: FAIL');
  for (const r of results.filter((x) => x.status === 'FAIL')) {
    console.log(`  - ${r.name}: ${r.detail}`);
  }
  process.exit(1);
}
console.log('RESULT: PASS');
if (counts.WARN > 0) console.log(`Note: ${counts.WARN} warning(s) did not fail verification.`);
if (OFFLINE) console.log('Offline mode: live RPC and app URL checks were skipped.');
