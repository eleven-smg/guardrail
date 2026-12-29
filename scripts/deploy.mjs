#!/usr/bin/env node
/**
 * Guardrail — reproducible testnet deployment (P8).
 *
 * Uses ONLY the repo-local Stellar identity directory `.stellar` (never the
 * global ~/.config/stellar credentials) and the `stellar` CLI to deploy the
 * Guardrail contract, then backs up and updates deployments/testnet.json.
 *
 * Modes:
 *   --dry-run   Default. Validates the wasm artifact and repo-local identity,
 *               prints the exact commands that would run, and changes nothing.
 *               Exits 0 even when the wasm/CLI/identity are missing (prints the
 *               exact steps to fix that).
 *   --execute   Real testnet deploy. Requires STELLAR_DEPLOY_OK=1, a working
 *               stellar CLI, the repo-local `deployer` identity and a built
 *               guardrail.wasm. Backs up deployments/testnet.json first.
 *
 * Usage (repo root):
 *   node scripts/deploy.mjs --dry-run
 *   $env:STELLAR_DEPLOY_OK = "1"; node scripts/deploy.mjs --execute
 *
 * Environment:
 *   STELLAR_BIN        path to stellar CLI (default: `stellar` on PATH, then
 *                      the standard Windows install path)
 *   STELLAR_DEPLOY_OK  must be "1" for --execute
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_DIR = path.join(ROOT, '.stellar');
const IDENTITY_DIR = path.join(CONFIG_DIR, 'identity');
const DEPLOYMENTS_PATH = path.join(ROOT, 'deployments/testnet.json');
const DEPLOYER_IDENTITY = 'deployer';
const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';
const DEFAULT_RPC_URL = 'https://soroban-testnet.stellar.org';
const WASM_CANDIDATES = [
  'contracts/guardrail/target/wasm32v1-none/release/guardrail.wasm',
  'target/wasm32v1-none/release/guardrail.wasm',
  'deployments/guardrail.wasm',
];

const argv = process.argv.slice(2);
const flags = new Set(argv);
const knownFlags = new Set(['--dry-run', '--execute', '--help', '-h']);

if (flags.has('--help') || flags.has('-h')) {
  console.log(`Guardrail reproducible testnet deploy

Usage:
  node scripts/deploy.mjs --dry-run
  STELLAR_DEPLOY_OK=1 node scripts/deploy.mjs --execute

Modes:
  --dry-run   Validate wasm + repo-local identity and print the exact commands.
              Changes nothing. Default when --execute is not passed.
  --execute   Deploy to Stellar Testnet, back up and update deployments/testnet.json.
              Requires STELLAR_DEPLOY_OK=1.

Environment:
  STELLAR_BIN        Path to the stellar CLI (default: stellar on PATH, then
                     the standard Windows install path).
  STELLAR_DEPLOY_OK  Must be 1 to allow --execute.

Credentials: only the repo-local .stellar config dir is used; the global
~/.config/stellar config is never read or modified.`);
  process.exit(0);
}

const unknown = argv.filter((a) => !knownFlags.has(a));
if (unknown.length) {
  console.error(`Unknown argument(s): ${unknown.join(', ')}\nRun with --help for usage.`);
  process.exit(2);
}
if (flags.has('--dry-run') && flags.has('--execute')) {
  console.error('Choose one mode: --dry-run or --execute (not both).');
  process.exit(2);
}

const EXECUTE = flags.has('--execute');
const MODE = EXECUTE ? 'execute' : 'dry-run';

// ---------------------------------------------------------------- helpers

function readJson(absPath) {
  return JSON.parse(fs.readFileSync(absPath, 'utf8'));
}

function resolveStellarBin() {
  const candidates = [];
  if (process.env.STELLAR_BIN) candidates.push(process.env.STELLAR_BIN);
  candidates.push('stellar');
  if (process.platform === 'win32') {
    candidates.push('C:\\Program Files (x86)\\Stellar CLI\\stellar.exe');
    if (process.env.LOCALAPPDATA) {
      candidates.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'Stellar CLI', 'stellar.exe'));
    }
  }
  for (const bin of candidates) {
    if (!bin) continue;
    if ((bin.includes('/') || bin.includes('\\')) && !fs.existsSync(bin)) continue;
    try {
      const res = spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 8_000 });
      if (res.status === 0) {
        return {
          bin,
          version: String(res.stdout || '')
            .split(/\r?\n/)[0]
            .trim(),
        };
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

function listRepoIdentities() {
  if (!fs.existsSync(IDENTITY_DIR)) return [];
  return fs
    .readdirSync(IDENTITY_DIR)
    .filter((name) => name.endsWith('.toml'))
    .map((name) => name.replace(/\.toml$/, ''))
    .sort();
}

function readPublicKey(stellar, identity) {
  if (!stellar) return null;
  // Only asks the CLI for the PUBLIC key; secret material is never printed.
  const res = spawnSync(
    stellar.bin,
    ['--config-dir', CONFIG_DIR, '-q', 'keys', 'public-key', identity],
    { encoding: 'utf8', timeout: 10_000 },
  );
  if (res.status !== 0) return null;
  const match = /G[A-Z2-7]{55}/.exec(String(res.stdout || ''));
  return match ? match[0] : null;
}

function findWasm() {
  for (const rel of WASM_CANDIDATES) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) continue;
    const buf = fs.readFileSync(abs);
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    const magicOk =
      buf.length >= 8 && buf[0] === 0x00 && buf[1] === 0x61 && buf[2] === 0x73 && buf[3] === 0x6d;
    return { rel, abs, size: buf.length, hash, magicOk };
  }
  return null;
}

function shellQuote(value) {
  return `"${String(value).replace(/"/g, '\\"')}"`;
}

function formatCommand(bin, argvList) {
  const prefix = bin.includes(' ') ? shellQuote(bin) : bin;
  return [prefix, ...argvList.map((a) => (/[\s;"]/.test(a) ? shellQuote(a) : a))].join(' ');
}

// ---------------------------------------------------------------- inspect state

let deployments = null;
let deploymentsError = null;
try {
  deployments = readJson(DEPLOYMENTS_PATH);
} catch (err) {
  deploymentsError = err;
}

const rpcUrl = deployments?.rpcUrl || DEFAULT_RPC_URL;
const networkPassphrase = deployments?.networkPassphrase || TESTNET_PASSPHRASE;
const explorer = deployments?.explorer || 'https://stellar.expert/explorer/testnet';
const admin = deployments?.admin || deployments?.deployer || '';
const existingGuardrail = deployments?.contracts?.guardrail || {};
const existingTusd = deployments?.contracts?.tusd || {};

const stellar = resolveStellarBin();
const identities = listRepoIdentities();
const hasDeployerIdentity = identities.includes(DEPLOYER_IDENTITY);
const deployerPublicKey = hasDeployerIdentity ? readPublicKey(stellar, DEPLOYER_IDENTITY) : null;
const wasm = findWasm();
const deployerPubForPlan = deployerPublicKey || deployments?.deployer || '<DEPLOYER_G_ADDRESS>';

const problems = [];
if (deploymentsError) problems.push(`deployments/testnet.json unreadable: ${deploymentsError.message}`);
if (deployments && deployments.network !== 'testnet') {
  problems.push(`deployments/testnet.json network is "${deployments.network}", expected "testnet"`);
}
if (!stellar) problems.push('stellar CLI not found (set STELLAR_BIN or install Stellar CLI v30+)');
if (!hasDeployerIdentity) {
  problems.push(`repo-local identity "${DEPLOYER_IDENTITY}" not found in .stellar/identity`);
}
if (hasDeployerIdentity && !deployerPublicKey && stellar) {
  problems.push(`could not read public key for repo-local identity "${DEPLOYER_IDENTITY}"`);
}
if (!wasm) problems.push('built guardrail.wasm not found');
if (wasm && !wasm.magicOk) problems.push(`wasm artifact is not a valid wasm binary: ${wasm.rel}`);

// ---------------------------------------------------------------- plan output

console.log('=== Guardrail deploy plan (Stellar Testnet) ===');
console.log(`mode:              ${MODE.toUpperCase()}`);
console.log(`repo:              ${ROOT}`);
console.log(`config dir:        ${CONFIG_DIR}  (repo-local only; global ~/.config/stellar is never used)`);
console.log(`stellar CLI:       ${stellar ? `${stellar.version} (${stellar.bin})` : 'NOT FOUND'}`);
console.log(`repo identities:   ${identities.length ? identities.join(', ') : '(none)'}  [file names only; no secrets read or printed]`);
console.log(`deployer identity: ${hasDeployerIdentity ? DEPLOYER_IDENTITY : 'MISSING'}`);
console.log(`deployer address:  ${deployerPublicKey || (deployments?.deployer ? `${deployments.deployer} (from deployments/testnet.json; not verified via CLI)` : 'unknown')}`);
console.log(`network:           testnet  (${networkPassphrase})`);
console.log(`rpc:               ${rpcUrl}`);
console.log(`admin (constructor): ${admin || '<ADMIN_G_ADDRESS>'}`);
console.log('');

if (deploymentsError) {
  console.log(`existing deployment: ERROR — ${deploymentsError.message}`);
} else {
  console.log('existing deployment (deployments/testnet.json):');
  console.log(`  guardrail: ${existingGuardrail.id || 'missing'}  wasm ${existingGuardrail.wasmHash || 'missing'} (${existingGuardrail.wasmSizeBytes ?? '?'} bytes)`);
  console.log(`  tusd:      ${existingTusd.id || 'missing'}  wasm ${existingTusd.wasmHash || 'missing'} (${existingTusd.wasmSizeBytes ?? '?'} bytes)`);
}
console.log('');

if (wasm) {
  const matchesRecorded =
    deployments?.contracts?.guardrail?.wasmHash &&
    wasm.hash === String(deployments.contracts.guardrail.wasmHash).toLowerCase() &&
    wasm.size === deployments.contracts.guardrail.wasmSizeBytes;
  console.log(`wasm artifact:     ${wasm.rel}`);
  console.log(`  size:            ${wasm.size} bytes`);
  console.log(`  sha256:          ${wasm.hash}`);
  console.log(`  wasm magic:      ${wasm.magicOk ? 'ok' : 'INVALID'}`);
  console.log(`  matches recorded: ${matchesRecorded ? 'yes' : 'no (this deploy would install a new wasm hash)'}`);
} else {
  console.log('wasm artifact:     NOT FOUND');
}
console.log('');

// Exact commands that --execute runs (and that a human can run by hand).
const deployArgs = [
  '--config-dir',
  CONFIG_DIR,
  'contract',
  'deploy',
  '--wasm',
  wasm ? wasm.abs : path.join(ROOT, WASM_CANDIDATES[0]),
  '--source-account',
  DEPLOYER_IDENTITY,
  '--network-passphrase',
  networkPassphrase,
  '--rpc-url',
  rpcUrl,
  '--',
  '--admin',
  admin || deployerPubForPlan,
];
const deployCmd = formatCommand(stellar?.bin || 'stellar', deployArgs);

const invokeArgs = [
  '--config-dir',
  CONFIG_DIR,
  'contract',
  'invoke',
  '--id',
  '<NEW_GUARDRAIL_CONTRACT_ID>',
  '--source-account',
  DEPLOYER_IDENTITY,
  '--send',
  'no',
  '--network-passphrase',
  networkPassphrase,
  '--rpc-url',
  rpcUrl,
  '--',
  'version',
];
const invokeCmd = formatCommand(stellar?.bin || 'stellar', invokeArgs);

console.log('exact deploy command:');
console.log(`  ${deployCmd}`);
console.log('');
console.log('exact post-deploy version check:');
console.log(`  ${invokeCmd}`);
console.log('');
console.log('--execute also does:');
console.log('  1. requires STELLAR_DEPLOY_OK=1');
console.log('  2. copies deployments/testnet.json to deployments/testnet.backup-<UTC timestamp>.json');
console.log('  3. runs the deploy command above and parses the new contract id');
console.log('  4. updates deployments/testnet.json (guardrail id, wasmHash, wasmSizeBytes, deployTx, deployedAt, url)');
console.log('  5. runs the read-only version() check against the new contract');
console.log('  6. reminds you to update app/src/deployments.json, then run smoke/e2e/verify');
console.log('');

// ---------------------------------------------------------------- missing prerequisites

function printHumanSteps() {
  console.log('Missing prerequisites — exact steps:');
  let n = 1;
  if (!stellar) {
    console.log(`  ${n++}. Install Stellar CLI v30+ (so \`stellar --version\` works) or set STELLAR_BIN to the full path of stellar.exe.`);
  }
  if (!wasm) {
    console.log(`  ${n++}. Build the wasm from the repo root: \`stellar contract build\` (or \`npm run build:wasm\`), then confirm ${WASM_CANDIDATES[0]} exists.`);
  } else if (!wasm.magicOk) {
    console.log(`  ${n++}. Rebuild the wasm (current ${wasm.rel} is not a valid wasm binary): \`stellar contract build\`.`);
  }
  if (!hasDeployerIdentity) {
    console.log(`  ${n++}. Create the repo-local identity (never global): \`stellar --config-dir ${shellQuote(CONFIG_DIR)} keys generate ${DEPLOYER_IDENTITY}\`.`);
    console.log(`  ${n++}. Fund it on testnet: \`stellar --config-dir ${shellQuote(CONFIG_DIR)} keys fund ${DEPLOYER_IDENTITY} --rpc-url ${shellQuote(rpcUrl)}\` (or Friendbot: https://friendbot.stellar.org?addr=<DEPLOYER_G_ADDRESS>).`);
  } else if (!deployerPublicKey) {
    console.log(`  ${n++}. Check the repo-local identity: \`stellar --config-dir ${shellQuote(CONFIG_DIR)} keys public-key ${DEPLOYER_IDENTITY}\`.`);
  }
  if (deploymentsError || (deployments && deployments.network !== 'testnet')) {
    console.log(`  ${n++}. Restore a valid testnet deployments/testnet.json (network must be "testnet").`);
  }
  console.log(`  ${n++}. Re-run: \`node scripts/deploy.mjs --dry-run\` (add \`--execute\` with STELLAR_DEPLOY_OK=1 when ready).`);
}

if (problems.length) {
  console.log('Prerequisite problems:');
  for (const p of problems) console.log(`  - ${p}`);
  console.log('');
  printHumanSteps();
  console.log('');
  if (EXECUTE) {
    console.error('Refusing to execute: fix the prerequisites above first.');
    process.exit(1);
  }
  console.log('Dry run complete (no files changed).');
  process.exit(0);
}

if (!EXECUTE) {
  console.log('Dry run complete (no files changed).');
  process.exit(0);
}

// ---------------------------------------------------------------- execute

if (process.env.STELLAR_DEPLOY_OK !== '1') {
  console.error('Refusing to deploy: --execute requires STELLAR_DEPLOY_OK=1 in the environment.');
  process.exit(1);
}

if (!admin) {
  console.error('Refusing to deploy: no admin address in deployments/testnet.json.');
  process.exit(1);
}
if (deployerPublicKey && admin !== deployerPublicKey) {
  console.log(`Note: constructor admin (${admin}) differs from deployer (${deployerPublicKey}); using admin from deployments/testnet.json.`);
}

const stamp = new Date()
  .toISOString()
  .replace(/[-:]/g, '')
  .replace(/\.\d+Z$/, 'Z');
const backupPath = path.join(ROOT, 'deployments', `testnet.backup-${stamp}.json`);
fs.copyFileSync(DEPLOYMENTS_PATH, backupPath);
console.log(`Backup written: ${path.relative(ROOT, backupPath).replace(/\\/g, '/')}`);

console.log('Running deploy...');
const deployRes = spawnSync(stellar.bin, deployArgs, {
  cwd: ROOT,
  encoding: 'utf8',
  timeout: 180_000,
  env: { ...process.env, STELLAR_CONFIG_DIR: CONFIG_DIR },
});
if (deployRes.stdout) process.stdout.write(deployRes.stdout);
if (deployRes.stderr) process.stderr.write(deployRes.stderr);
if (deployRes.error) {
  console.error(`Deploy failed to start: ${deployRes.error.message}`);
  process.exit(1);
}
if (deployRes.status !== 0) {
  console.error(`Deploy failed with exit code ${deployRes.status}. Backup kept at ${path.relative(ROOT, backupPath)}.`);
  process.exit(1);
}

const combined = `${deployRes.stdout || ''}\n${deployRes.stderr || ''}`;
const ids = combined.match(/C[A-Z2-7]{55}/g) || [];
const newContractId = ids[ids.length - 1];
if (!newContractId) {
  console.error('Deploy command succeeded but no contract id (C...) was found in its output. deployments/testnet.json was NOT changed.');
  process.exit(1);
}

// Try to capture the deploy transaction hash only from output that mentions
// "transaction"/"tx" so the wasm hash is not mistaken for a tx hash.
let deployTx = null;
for (const line of combined.split(/\r?\n/)) {
  if (!/transaction|\btx\b/i.test(line)) continue;
  const m = /\b([0-9a-f]{64})\b/i.exec(line);
  if (m) {
    deployTx = m[1].toLowerCase();
    break;
  }
}

const updated = readJson(DEPLOYMENTS_PATH);
const previous = updated.contracts?.guardrail || {};
updated.contracts = updated.contracts || {};
updated.contracts.guardrail = {
  ...previous,
  id: newContractId,
  wasmHash: wasm.hash,
  wasmSizeBytes: wasm.size,
  deployTx: deployTx ?? null,
  deployedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  version: 'guardrail-1.0.0',
  url: `${explorer}/contract/${newContractId}`,
};
fs.writeFileSync(DEPLOYMENTS_PATH, `${JSON.stringify(updated, null, 2)}\n`, 'utf8');
console.log(`Updated deployments/testnet.json: guardrail id ${newContractId}`);

if (!deployTx) {
  console.log('WARNING: could not parse the deploy tx hash from the CLI output; set contracts.guardrail.deployTx in deployments/testnet.json from the explorer before running verify.');
}

console.log('Verifying version() on the new contract (read-only)...');
const versionRes = spawnSync(
  stellar.bin,
  [
    '--config-dir',
    CONFIG_DIR,
    'contract',
    'invoke',
    '--id',
    newContractId,
    '--source-account',
    DEPLOYER_IDENTITY,
    '--send',
    'no',
    '--network-passphrase',
    networkPassphrase,
    '--rpc-url',
    rpcUrl,
    '--',
    'version',
  ],
  { cwd: ROOT, encoding: 'utf8', timeout: 60_000, env: { ...process.env, STELLAR_CONFIG_DIR: CONFIG_DIR } },
);
if (versionRes.stdout) process.stdout.write(versionRes.stdout);
if (versionRes.stderr) process.stderr.write(versionRes.stderr);
if (versionRes.status !== 0) {
  console.error('version() check failed; inspect the contract before continuing.');
  process.exit(1);
}

console.log('');
console.log('Deploy complete. Next steps:');
console.log('  1. Update app/src/deployments.json with the new guardrail id/wasmHash/deployTx.');
console.log('  2. Run `node scripts/smoke.mjs` and `node scripts/e2e-demo.mjs`.');
console.log('  3. Run `node scripts/verify.mjs`.');
