import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import Fastify, { type FastifyInstance } from 'fastify';
import { StrKey } from '@stellar/stellar-sdk';
import { GuardrailClient, Keypair, TokenClient, rpc } from '@guardrail/sdk';
import type { Plan, Policy, Stats, Subscription } from '@guardrail/sdk';

import { faucet, type TokenClientLike } from './faucet';
import { relayer, type RelayerClientLike, type RelaySubmitResult } from './relayer';
import {
  decodeEventSummary,
  type EventsServerLike,
  type IndexerEvent,
} from './indexer';
import { jsonSafe } from './serialize';

export const FALLBACK_CONTRACT_ID =
  'CBXDUQIFG7MUQ3B7ZKI7WEHHYKNAH7DPE5XDOMHJIAS5SV4W5N5LPIBL';
export const FALLBACK_TOKEN_ID =
  'CBHJCT32QTBFTCW7MMUV4UYRHFYYWCFRVTXPGR3FFY6X2W3SGFMJOGYQ';
export const FALLBACK_RPC_URL = 'https://soroban-testnet.stellar.org';
export const FALLBACK_NETWORK_PASSPHRASE = 'Test SDF Network ; September 2015';

const DEPLOYMENTS_PATH = fileURLToPath(
  new URL('../../deployments/testnet.json', import.meta.url),
);

interface DeploymentFile {
  network?: string;
  networkPassphrase?: string;
  rpcUrl?: string;
  deployer?: string;
  admin?: string;
  contracts?: {
    guardrail?: { id?: string };
    tusd?: { id?: string };
  };
}

function readDeployments(): DeploymentFile {
  try {
    return JSON.parse(fs.readFileSync(DEPLOYMENTS_PATH, 'utf8')) as DeploymentFile;
  } catch {
    return {};
  }
}

export interface ServerConfig {
  contractId: string;
  tokenId: string;
  rpcUrl: string;
  networkPassphrase: string;
  readSource?: string;
  faucetSeed?: string;
  feePayerSeed?: string;
  network: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const deployments = readDeployments();
  const readSource = env.READ_SOURCE || deployments.deployer || deployments.admin || undefined;
  return {
    contractId:
      env.CONTRACT_ID || deployments.contracts?.guardrail?.id || FALLBACK_CONTRACT_ID,
    tokenId: env.TOKEN_ID || deployments.contracts?.tusd?.id || FALLBACK_TOKEN_ID,
    rpcUrl: env.RPC_URL || deployments.rpcUrl || FALLBACK_RPC_URL,
    networkPassphrase:
      env.NETWORK_PASSPHRASE || deployments.networkPassphrase || FALLBACK_NETWORK_PASSPHRASE,
    readSource,
    faucetSeed: env.FAUCET_SEED || undefined,
    feePayerSeed: env.FEE_PAYER_SEED || undefined,
    network: env.NETWORK || deployments.network || 'testnet',
  };
}

export interface GuardrailClientLike {
  stats(source?: string): Promise<Stats>;
  listPolicies(owner: string, source?: string): Promise<Policy[]>;
  listPlans(merchant: string, source?: string): Promise<Plan[]>;
  listSubscriptions(subscriber: string, source?: string): Promise<Subscription[]>;
  submit?(
    tx: unknown,
    opts?: { timeoutMs?: number },
  ): Promise<RelaySubmitResult>;
}

export interface ServerClients {
  guardrail?: GuardrailClientLike | null;
  token?: TokenClientLike | null;
  server?: EventsServerLike | null;
}

export interface BuildServerOptions {
  config?: Partial<ServerConfig>;
  clients?: ServerClients;
  /** Injectable override for relayer submission (tests). */
  submit?: (tx: unknown) => Promise<RelaySubmitResult>;
  faucetCooldownMs?: number;
  /** Injectable clock for the faucet rate limiter (tests). */
  now?: () => number;
  logger?: boolean;
}

function resolveInjected<T>(injected: T | null | undefined, make: () => T | undefined): T | undefined {
  if (injected === null) return undefined;
  if (injected !== undefined) return injected;
  return make();
}

function isGAddress(value: unknown): value is string {
  return typeof value === 'string' && StrKey.isValidEd25519PublicKey(value);
}

function isContractId(value: unknown): value is string {
  return typeof value === 'string' && StrKey.isValidContract(value);
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

/**
 * Create the Guardrail API server without starting it. Tests can inject fake
 * clients and call `app.inject(...)`; `npm start` listens in the entry guard
 * at the bottom of this file.
 */
export function buildServer(opts: BuildServerOptions = {}): FastifyInstance {
  const config: ServerConfig = { ...loadConfig(), ...(opts.config ?? {}) };
  const injected = opts.clients ?? {};

  const guardrail = resolveInjected<GuardrailClientLike>(injected.guardrail, () => {
    if (!config.contractId) return undefined;
    return new GuardrailClient({
      contractId: config.contractId,
      tokenId: config.tokenId || undefined,
      rpcUrl: config.rpcUrl,
      networkPassphrase: config.networkPassphrase,
      readSource: config.readSource,
    });
  });

  const token = resolveInjected<TokenClientLike>(injected.token, () => {
    if (!config.tokenId) return undefined;
    let source = config.readSource ?? '';
    if (!source && config.faucetSeed) {
      try {
        source = Keypair.fromSecret(config.faucetSeed).publicKey();
      } catch {
        source = '';
      }
    }
    return new TokenClient({
      tokenId: config.tokenId,
      source,
      rpcUrl: config.rpcUrl,
      networkPassphrase: config.networkPassphrase,
    });
  });

  const rpcServer = resolveInjected<EventsServerLike>(injected.server, () =>
    new rpc.Server(config.rpcUrl),
  );

  const app = Fastify({ logger: opts.logger ?? false });

  // Health check (no chain call).
  app.get('/api/health', async () => ({
    status: 'ok',
    timestamp: new Date().toISOString(),
    network: config.network,
  }));

  // Contract-wide stats.
  app.get('/api/stats', async (request, reply) => {
    const query = (request.query ?? {}) as Record<string, unknown>;
    const sourceParam = query.source;
    if (sourceParam !== undefined && !isGAddress(sourceParam)) {
      return reply.code(400).send({ error: 'source must be a valid Stellar G address' });
    }
    const source = (sourceParam as string | undefined) ?? config.readSource;
    if (!guardrail) {
      return reply.code(503).send({ error: 'Guardrail client not configured' });
    }
    if (!source) {
      return reply.code(400).send({ error: 'source is required (query source or READ_SOURCE)' });
    }
    try {
      const stats = await guardrail.stats(source);
      return jsonSafe(stats);
    } catch (err) {
      request.log.error({ err: errorMessage(err, 'stats failed') }, 'stats failed');
      return reply.code(502).send({ error: errorMessage(err, 'Failed to read stats') });
    }
  });

  // Policies listing.
  app.get('/api/policies', async (request, reply) => {
    const query = (request.query ?? {}) as Record<string, unknown>;
    const owner = query.owner;
    if (owner === undefined || owner === '') {
      return reply.code(400).send({ error: 'owner is required' });
    }
    if (!isGAddress(owner)) {
      return reply.code(400).send({ error: 'owner must be a valid Stellar G address' });
    }
    const sourceParam = query.source;
    if (sourceParam !== undefined && !isGAddress(sourceParam)) {
      return reply.code(400).send({ error: 'source must be a valid Stellar G address' });
    }
    if (!guardrail) {
      return reply.code(503).send({ error: 'Guardrail client not configured' });
    }
    try {
      const policies = await guardrail.listPolicies(
        owner,
        (sourceParam as string | undefined) ?? config.readSource,
      );
      return { owner, policies: jsonSafe(policies) };
    } catch (err) {
      request.log.error({ err: errorMessage(err, 'listPolicies failed') }, 'listPolicies failed');
      return reply.code(502).send({ error: errorMessage(err, 'Failed to list policies') });
    }
  });

  // Plans listing.
  app.get('/api/plans', async (request, reply) => {
    const query = (request.query ?? {}) as Record<string, unknown>;
    const merchant = query.merchant;
    if (merchant === undefined || merchant === '') {
      return reply.code(400).send({ error: 'merchant is required' });
    }
    if (!isGAddress(merchant)) {
      return reply.code(400).send({ error: 'merchant must be a valid Stellar G address' });
    }
    const sourceParam = query.source;
    if (sourceParam !== undefined && !isGAddress(sourceParam)) {
      return reply.code(400).send({ error: 'source must be a valid Stellar G address' });
    }
    if (!guardrail) {
      return reply.code(503).send({ error: 'Guardrail client not configured' });
    }
    try {
      const plans = await guardrail.listPlans(
        merchant,
        (sourceParam as string | undefined) ?? config.readSource,
      );
      return { merchant, plans: jsonSafe(plans) };
    } catch (err) {
      request.log.error({ err: errorMessage(err, 'listPlans failed') }, 'listPlans failed');
      return reply.code(502).send({ error: errorMessage(err, 'Failed to list plans') });
    }
  });

  // Subscriptions listing.
  app.get('/api/subscriptions', async (request, reply) => {
    const query = (request.query ?? {}) as Record<string, unknown>;
    const subscriber = query.subscriber;
    if (subscriber === undefined || subscriber === '') {
      return reply.code(400).send({ error: 'subscriber is required' });
    }
    if (!isGAddress(subscriber)) {
      return reply.code(400).send({ error: 'subscriber must be a valid Stellar G address' });
    }
    const sourceParam = query.source;
    if (sourceParam !== undefined && !isGAddress(sourceParam)) {
      return reply.code(400).send({ error: 'source must be a valid Stellar G address' });
    }
    if (!guardrail) {
      return reply.code(503).send({ error: 'Guardrail client not configured' });
    }
    try {
      const subscriptions = await guardrail.listSubscriptions(
        subscriber,
        (sourceParam as string | undefined) ?? config.readSource,
      );
      return { subscriber, subscriptions: jsonSafe(subscriptions) };
    } catch (err) {
      request.log.error(
        { err: errorMessage(err, 'listSubscriptions failed') },
        'listSubscriptions failed',
      );
      return reply.code(502).send({ error: errorMessage(err, 'Failed to list subscriptions') });
    }
  });

  // Contract event activity via Soroban RPC getEvents.
  // If the RPC endpoint rejects/does not support getEvents, respond 502 with
  // the RPC error message.
  app.get('/api/activity', async (request, reply) => {
    const query = (request.query ?? {}) as Record<string, unknown>;
    const contractParam = query.contract;
    let contractId = config.contractId;
    if (contractParam !== undefined) {
      if (!isContractId(contractParam)) {
        return reply.code(400).send({ error: 'contract must be a valid Stellar C contract id' });
      }
      contractId = contractParam;
    }
    if (!isContractId(contractId)) {
      return reply.code(400).send({ error: 'contract id is not configured or invalid' });
    }

    let startLedger = 1;
    if (query.startLedger !== undefined) {
      const raw = String(query.startLedger);
      if (!/^\d+$/.test(raw)) {
        return reply.code(400).send({ error: 'startLedger must be a non-negative integer' });
      }
      startLedger = Number(raw);
      if (!Number.isSafeInteger(startLedger)) {
        return reply.code(400).send({ error: 'startLedger is out of range' });
      }
    }

    let limit = 100;
    if (query.limit !== undefined) {
      const raw = String(query.limit);
      if (!/^\d+$/.test(raw)) {
        return reply.code(400).send({ error: 'limit must be an integer between 1 and 100' });
      }
      limit = Number(raw);
      if (limit < 1 || limit > 100) {
        return reply.code(400).send({ error: 'limit must be an integer between 1 and 100' });
      }
    }

    if (!rpcServer) {
      return reply.code(503).send({ error: 'Soroban RPC server not configured' });
    }

    try {
      const response = await rpcServer.getEvents({
        filters: [{ type: 'contract', contractIds: [contractId] }],
        startLedger,
        limit,
      });
      const events: IndexerEvent[] = (response.events ?? []).map((ev) => decodeEventSummary(ev));
      return {
        contractId,
        startLedger,
        latestLedger: response.latestLedger ?? startLedger,
        cursor: response.cursor,
        events: jsonSafe(events),
      };
    } catch (err) {
      request.log.error({ err: errorMessage(err, 'getEvents failed') }, 'getEvents failed');
      return reply.code(502).send({
        error: `Soroban RPC getEvents failed: ${errorMessage(err, 'unknown error')}`,
      });
    }
  });

  // Relayer: POST /api/relay (real submission, no mock fallback).
  app.register(relayer, {
    guardrail: guardrail as RelayerClientLike | undefined,
    submit: opts.submit,
    networkPassphrase: config.networkPassphrase,
    defaultFeePayerSeed: config.feePayerSeed,
  });

  // Faucet: POST /api/faucet (prepared XDR + rate limit, no fake hash).
  app.register(faucet, {
    token: token ?? undefined,
    cooldownMs: opts.faucetCooldownMs,
    now: opts.now,
  });

  return app;
}

const isMainModule = (() => {
  try {
    const argv1 = process.argv[1];
    if (!argv1) return false;
    return import.meta.url === pathToFileURL(path.resolve(argv1)).href;
  } catch {
    return false;
  }
})();

if (isMainModule) {
  const app = buildServer();
  const port = Number(process.env.PORT || 3000);
  app
    .listen({ port, host: '0.0.0.0' })
    .then(() => {
      console.log('Guardrail server listening on', app.server.address);
    })
    .catch((err) => {
      console.error('Guardrail server failed to start:', err);
      process.exit(1);
    });
}
