import { describe, it, expect, vi } from 'vitest';
import {
  Account,
  BASE_FEE,
  FeeBumpTransaction,
  Keypair,
  Operation,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
} from '@stellar/stellar-sdk';
import type { Plan, Policy, Stats, Subscription } from '@guardrail/sdk';

import {
  buildServer,
  FALLBACK_CONTRACT_ID,
  FALLBACK_NETWORK_PASSPHRASE,
  type GuardrailClientLike,
} from '../src/index';
import type { EventsServerLike } from '../src/indexer';
import type { TokenClientLike } from '../src/faucet';
import type { RelaySubmitResult } from '../src/relayer';

const OWNER = Keypair.random().publicKey();
const MERCHANT = Keypair.random().publicKey();
const SUBSCRIBER = Keypair.random().publicKey();
const SOURCE = Keypair.random().publicKey();

function samplePolicy(owner: string): Policy {
  return {
    id: 7n,
    owner,
    subject: SUBSCRIBER,
    token: 'CTOKEN',
    label: 'Groceries',
    perTxCap: 100_000_000n,
    periodCap: 500_000_000n,
    periodSeconds: 86_400,
    periodStart: 1_700_000_000,
    periodSpent: 25_000_000n,
    totalSpent: 75_000_000n,
    spendCount: 3,
    allowAllMerchants: false,
    allowlist: [MERCHANT],
    expiresAt: 1_800_000_000,
    paused: false,
    revoked: false,
    createdAt: 1_699_000_000,
    balance: 400_000_000n,
  };
}

function samplePlan(merchant: string): Plan {
  return {
    id: 9n,
    merchant,
    token: 'CTOKEN',
    name: 'Pro',
    price: 50_000_000n,
    periodSeconds: 2_592_000,
    active: true,
    subscriberCount: 4,
    createdAt: 1_699_000_000,
  };
}

function sampleSubscription(subscriber: string): Subscription {
  return {
    id: 11n,
    planId: 9n,
    policyId: 7n,
    subscriber,
    merchant: MERCHANT,
    token: 'CTOKEN',
    amount: 50_000_000n,
    active: true,
    paused: false,
    lastChargedAt: 1_700_000_000,
    nextChargeAt: 1_702_592_000,
    chargeCount: 2,
    totalCharged: 100_000_000n,
    createdAt: 1_699_000_000,
  };
}

function makeFakeGuardrail(overrides: Partial<GuardrailClientLike> = {}) {
  const guardrail: GuardrailClientLike = {
    stats: vi.fn(async (): Promise<Stats> => ({
      policies: 12n,
      plans: 5n,
      subscriptions: 9n,
      volume: 123_456_789_012_345_678_901n,
      paused: false,
    })),
    listPolicies: vi.fn(async (owner: string) => [samplePolicy(owner)]),
    listPlans: vi.fn(async (merchant: string) => [samplePlan(merchant)]),
    listSubscriptions: vi.fn(async (subscriber: string) => [sampleSubscription(subscriber)]),
    ...overrides,
  };
  return guardrail;
}

function makeFakeToken(overrides: Partial<TokenClientLike> = {}): TokenClientLike {
  return {
    prepareFaucet: vi.fn(async (to: string) => ({
      toXDR: (format: string) => (format === 'base64' ? `FAKE_XDR_${to}` : ''),
    })),
    ...overrides,
  };
}

function makeFakeRpcServer(
  getEvents: EventsServerLike['getEvents'],
): EventsServerLike {
  return { getEvents };
}

function buildSignedTx(): { tx: Transaction; signer: Keypair } {
  const signer = Keypair.random();
  const account = new Account(signer.publicKey(), '1');
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: FALLBACK_NETWORK_PASSPHRASE,
  })
    .addOperation(Operation.manageData({ name: 'guardrail-test', value: 'ok' }))
    .setTimeout(30)
    .build();
  tx.sign(signer);
  return { tx, signer };
}

function baseConfig() {
  return {
    contractId: FALLBACK_CONTRACT_ID,
    tokenId: 'CBHJCT32QTBFTCW7MMUV4UYRHFYYWCFRVTXPGR3FFY6X2W3SGFMJOGYQ',
    readSource: SOURCE,
    networkPassphrase: FALLBACK_NETWORK_PASSPHRASE,
    network: 'testnet',
  };
}

describe('GET /api/health', () => {
  it('returns ok with timestamp and network without calling chain clients', async () => {
    const guardrail = makeFakeGuardrail();
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail,
        token: null,
        server: makeFakeRpcServer(async () => ({ events: [] })),
      },
    });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('ok');
    expect(body.network).toBe('testnet');
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
    expect(guardrail.stats).not.toHaveBeenCalled();
    await app.close();
  });
});

describe('GET /api/stats', () => {
  it('serializes bigint stats to strings and passes source', async () => {
    const guardrail = makeFakeGuardrail();
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail,
        token: null,
        server: makeFakeRpcServer(async () => ({ events: [] })),
      },
    });
    const res = await app.inject({
      method: 'GET',
      url: `/api/stats?source=${SOURCE}`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      policies: '12',
      plans: '5',
      subscriptions: '9',
      volume: '123456789012345678901',
      paused: false,
    });
    expect(guardrail.stats).toHaveBeenCalledWith(SOURCE);
    await app.close();
  });

  it('uses configured readSource by default and returns 502 on client error', async () => {
    const guardrail = makeFakeGuardrail({
      stats: vi.fn(async () => {
        throw new Error('rpc exploded');
      }),
    });
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail,
        token: null,
        server: makeFakeRpcServer(async () => ({ events: [] })),
      },
    });
    const res = await app.inject({ method: 'GET', url: '/api/stats' });
    expect(res.statusCode).toBe(502);
    expect(res.json().error).toContain('rpc exploded');
    expect(guardrail.stats).toHaveBeenCalledWith(SOURCE);
    await app.close();
  });

  it('rejects an invalid source address with 400', async () => {
    const guardrail = makeFakeGuardrail();
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail,
        token: null,
        server: makeFakeRpcServer(async () => ({ events: [] })),
      },
    });
    const res = await app.inject({ method: 'GET', url: '/api/stats?source=not-an-address' });
    expect(res.statusCode).toBe(400);
    expect(guardrail.stats).not.toHaveBeenCalled();
    await app.close();
  });
});

describe('listing routes', () => {
  it('GET /api/policies returns JSON-safe policies', async () => {
    const guardrail = makeFakeGuardrail();
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail,
        token: null,
        server: makeFakeRpcServer(async () => ({ events: [] })),
      },
    });
    const res = await app.inject({ method: 'GET', url: `/api/policies?owner=${OWNER}` });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.owner).toBe(OWNER);
    expect(body.policies).toHaveLength(1);
    expect(body.policies[0].id).toBe('7');
    expect(body.policies[0].perTxCap).toBe('100000000');
    expect(body.policies[0].balance).toBe('400000000');
    expect(body.policies[0].label).toBe('Groceries');
    expect(guardrail.listPolicies).toHaveBeenCalledWith(OWNER, SOURCE);
    await app.close();
  });

  it('GET /api/policies returns 400 when owner is missing or invalid', async () => {
    const guardrail = makeFakeGuardrail();
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail,
        token: null,
        server: makeFakeRpcServer(async () => ({ events: [] })),
      },
    });
    const missing = await app.inject({ method: 'GET', url: '/api/policies' });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().error).toMatch(/owner/i);
    const invalid = await app.inject({ method: 'GET', url: '/api/policies?owner=GINVALID' });
    expect(invalid.statusCode).toBe(400);
    expect(guardrail.listPolicies).not.toHaveBeenCalled();
    await app.close();
  });

  it('GET /api/policies returns 502 when the client throws', async () => {
    const guardrail = makeFakeGuardrail({
      listPolicies: vi.fn(async () => {
        throw new Error('simulation failed');
      }),
    });
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail,
        token: null,
        server: makeFakeRpcServer(async () => ({ events: [] })),
      },
    });
    const res = await app.inject({ method: 'GET', url: `/api/policies?owner=${OWNER}` });
    expect(res.statusCode).toBe(502);
    expect(res.json().error).toContain('simulation failed');
    await app.close();
  });

  it('GET /api/plans returns JSON-safe plans and 502 on error', async () => {
    const guardrail = makeFakeGuardrail();
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail,
        token: null,
        server: makeFakeRpcServer(async () => ({ events: [] })),
      },
    });
    const res = await app.inject({ method: 'GET', url: `/api/plans?merchant=${MERCHANT}` });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.merchant).toBe(MERCHANT);
    expect(body.plans[0].id).toBe('9');
    expect(body.plans[0].price).toBe('50000000');
    expect(guardrail.listPlans).toHaveBeenCalledWith(MERCHANT, SOURCE);

    const missing = await app.inject({ method: 'GET', url: '/api/plans' });
    expect(missing.statusCode).toBe(400);
    await app.close();

    const failing = makeFakeGuardrail({
      listPlans: vi.fn(async () => {
        throw new Error('plan rpc down');
      }),
    });
    const app2 = buildServer({
      config: baseConfig(),
      clients: {
        guardrail: failing,
        token: null,
        server: makeFakeRpcServer(async () => ({ events: [] })),
      },
    });
    const errRes = await app2.inject({ method: 'GET', url: `/api/plans?merchant=${MERCHANT}` });
    expect(errRes.statusCode).toBe(502);
    expect(errRes.json().error).toContain('plan rpc down');
    await app2.close();
  });

  it('GET /api/subscriptions returns JSON-safe subscriptions and validates subscriber', async () => {
    const guardrail = makeFakeGuardrail();
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail,
        token: null,
        server: makeFakeRpcServer(async () => ({ events: [] })),
      },
    });
    const res = await app.inject({
      method: 'GET',
      url: `/api/subscriptions?subscriber=${SUBSCRIBER}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.subscriber).toBe(SUBSCRIBER);
    expect(body.subscriptions[0].id).toBe('11');
    expect(body.subscriptions[0].planId).toBe('9');
    expect(body.subscriptions[0].totalCharged).toBe('100000000');
    expect(guardrail.listSubscriptions).toHaveBeenCalledWith(SUBSCRIBER, SOURCE);

    const missing = await app.inject({ method: 'GET', url: '/api/subscriptions' });
    expect(missing.statusCode).toBe(400);
    await app.close();
  });
});

describe('GET /api/activity', () => {
  it('calls server.getEvents filtered by contract and decodes events', async () => {
    const getEvents = vi.fn(async () => ({
      latestLedger: 500,
      cursor: 'cursor-1',
      events: [
        {
          id: 'evt-1',
          ledger: 499,
          txHash: 'abc123',
          ledgerClosedAt: '2026-12-29T00:00:00Z',
          contractId: FALLBACK_CONTRACT_ID,
          topic: [nativeToScVal('spend', { type: 'symbol' })],
          value: nativeToScVal(42, { type: 'u32' }),
          inSuccessfulContractCall: true,
        },
      ],
    }));
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail: makeFakeGuardrail(),
        token: null,
        server: makeFakeRpcServer(getEvents as unknown as EventsServerLike['getEvents']),
      },
    });
    const res = await app.inject({
      method: 'GET',
      url: `/api/activity?contract=${FALLBACK_CONTRACT_ID}&startLedger=100`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.contractId).toBe(FALLBACK_CONTRACT_ID);
    expect(body.latestLedger).toBe(500);
    expect(body.cursor).toBe('cursor-1');
    expect(body.events).toHaveLength(1);
    expect(body.events[0]).toMatchObject({
      ledger: 499,
      txHash: 'abc123',
      topic: ['spend'],
      value: 42,
    });
    expect(getEvents).toHaveBeenCalledWith({
      filters: [{ type: 'contract', contractIds: [FALLBACK_CONTRACT_ID] }],
      startLedger: 100,
      limit: 100,
    });
    await app.close();
  });

  it('returns 400 for invalid query params', async () => {
    const getEvents = vi.fn(async () => ({ events: [] }));
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail: makeFakeGuardrail(),
        token: null,
        server: makeFakeRpcServer(getEvents as unknown as EventsServerLike['getEvents']),
      },
    });
    const badLedger = await app.inject({ method: 'GET', url: '/api/activity?startLedger=abc' });
    expect(badLedger.statusCode).toBe(400);
    const badContract = await app.inject({ method: 'GET', url: '/api/activity?contract=NOPE' });
    expect(badContract.statusCode).toBe(400);
    const badLimit = await app.inject({ method: 'GET', url: '/api/activity?limit=500' });
    expect(badLimit.statusCode).toBe(400);
    expect(getEvents).not.toHaveBeenCalled();
    await app.close();
  });

  it('returns 502 when RPC getEvents fails', async () => {
    const getEvents = vi.fn(async () => {
      throw new Error('method not found: getEvents');
    });
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail: makeFakeGuardrail(),
        token: null,
        server: makeFakeRpcServer(getEvents as unknown as EventsServerLike['getEvents']),
      },
    });
    const res = await app.inject({ method: 'GET', url: '/api/activity?startLedger=1' });
    expect(res.statusCode).toBe(502);
    expect(res.json().error).toContain('getEvents');
    await app.close();
  });
});

describe('POST /api/faucet', () => {
  it('validates the to address', async () => {
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail: makeFakeGuardrail(),
        token: makeFakeToken(),
        server: makeFakeRpcServer(async () => ({ events: [] })),
      },
    });
    const missing = await app.inject({ method: 'POST', url: '/api/faucet', payload: {} });
    expect(missing.statusCode).toBe(400);
    const invalid = await app.inject({
      method: 'POST',
      url: '/api/faucet',
      payload: { to: 'not-a-g-address' },
    });
    expect(invalid.statusCode).toBe(400);
    await app.close();
  });

  it('returns 503 when no token client is configured', async () => {
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail: makeFakeGuardrail(),
        token: null,
        server: makeFakeRpcServer(async () => ({ events: [] })),
      },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/faucet',
      payload: { to: OWNER },
    });
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toMatch(/not configured/i);
    await app.close();
  });

  it('returns prepared XDR and enforces the 60s per-address cooldown', async () => {
    let nowMs = 1_000_000;
    const token = makeFakeToken();
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail: makeFakeGuardrail(),
        token,
        server: makeFakeRpcServer(async () => ({ events: [] })),
      },
      now: () => nowMs,
    });
    const first = await app.inject({
      method: 'POST',
      url: '/api/faucet',
      payload: { to: OWNER },
    });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({
      success: true,
      txXdr: `FAKE_XDR_${OWNER}`,
      cooldownMs: 60_000,
    });
    expect(first.json().txHash).toBeUndefined();
    expect(token.prepareFaucet).toHaveBeenCalledWith(OWNER);

    nowMs += 15_000;
    const second = await app.inject({
      method: 'POST',
      url: '/api/faucet',
      payload: { to: OWNER },
    });
    expect(second.statusCode).toBe(429);
    expect(second.json().remainingMs).toBe(45_000);
    expect(second.json().error).toMatch(/rate limited/i);
    expect(token.prepareFaucet).toHaveBeenCalledTimes(1);

    // A different address is not blocked.
    const other = await app.inject({
      method: 'POST',
      url: '/api/faucet',
      payload: { to: MERCHANT },
    });
    expect(other.statusCode).toBe(200);

    nowMs += 46_000;
    const third = await app.inject({
      method: 'POST',
      url: '/api/faucet',
      payload: { to: OWNER },
    });
    expect(third.statusCode).toBe(200);
    expect(token.prepareFaucet).toHaveBeenCalledTimes(3);
    await app.close();
  });

  it('returns 502 when preparing the faucet transaction fails', async () => {
    const token = makeFakeToken({
      prepareFaucet: vi.fn(async () => {
        throw new Error('simulation rejected');
      }),
    });
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail: makeFakeGuardrail(),
        token,
        server: makeFakeRpcServer(async () => ({ events: [] })),
      },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/faucet',
      payload: { to: OWNER },
    });
    expect(res.statusCode).toBe(502);
    expect(res.json().error).toContain('simulation rejected');
    await app.close();
  });
});

describe('POST /api/relay', () => {
  it('returns 400 when innerTxXdr is missing or invalid', async () => {
    const submit = vi.fn(async () => ({ hash: 'unused' }));
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail: makeFakeGuardrail(),
        token: null,
        server: makeFakeRpcServer(async () => ({ events: [] })),
      },
      submit,
    });
    const missing = await app.inject({ method: 'POST', url: '/api/relay', payload: {} });
    expect(missing.statusCode).toBe(400);
    const invalid = await app.inject({
      method: 'POST',
      url: '/api/relay',
      payload: { innerTxXdr: 'not-xdr' },
    });
    expect(invalid.statusCode).toBe(400);
    expect(submit).not.toHaveBeenCalled();
    await app.close();
  });

  it('returns 503 when no submitter client is configured', async () => {
    const { tx } = buildSignedTx();
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail: null,
        token: null,
        server: makeFakeRpcServer(async () => ({ events: [] })),
      },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/relay',
      payload: { innerTxXdr: tx.toXDR() },
    });
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toMatch(/not configured/i);
    await app.close();
  });

  it('submits a signed transaction directly and returns the real hash/status', async () => {
    const { tx } = buildSignedTx();
    const submit = vi.fn(async (submitted: unknown): Promise<RelaySubmitResult> => {
      expect(submitted).toBeInstanceOf(Transaction);
      return { hash: 'deadbeef', status: 'SUCCESS' };
    });
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail: makeFakeGuardrail(),
        token: null,
        server: makeFakeRpcServer(async () => ({ events: [] })),
      },
      submit: submit as (tx: unknown) => Promise<RelaySubmitResult>,
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/relay',
      payload: { innerTxXdr: tx.toXDR(), maxFee: '250' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.hash).toBe('deadbeef');
    expect(body.status).toBe('success');
    expect(body.feePaid).toBe('250');
    expect(body.innerTxHash).toMatch(/^[0-9a-f]{64}$/);
    expect(submit).toHaveBeenCalledTimes(1);
    const submitted = submit.mock.calls[0][0] as Transaction;
    expect(submitted.fee).toBe('250');
    await app.close();
  });

  it('wraps the inner tx in a signed fee-bump transaction when feePayerSeed is provided', async () => {
    const { tx: innerTx } = buildSignedTx();
    const feePayer = Keypair.random();
    const submit = vi.fn(async (submitted: unknown): Promise<RelaySubmitResult> => {
      expect(submitted).toBeInstanceOf(FeeBumpTransaction);
      return { hash: 'feebump-hash', status: 'SUCCESS' };
    });
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail: makeFakeGuardrail(),
        token: null,
        server: makeFakeRpcServer(async () => ({ events: [] })),
      },
      submit: submit as (tx: unknown) => Promise<RelaySubmitResult>,
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/relay',
      payload: {
        innerTxXdr: innerTx.toXDR(),
        feePayerSeed: feePayer.secret(),
        maxFee: '300',
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.hash).toBe('feebump-hash');
    expect(body.status).toBe('success');
    expect(body.feePaid).toBe('300');
    expect(body.innerTxHash).toBe(Buffer.from(innerTx.hash()).toString('hex'));
    expect(submit).toHaveBeenCalledTimes(1);
    const submitted = submit.mock.calls[0][0] as FeeBumpTransaction;
    expect(submitted.feeSource).toBe(feePayer.publicKey());
    expect(submitted.fee).toBe('300');
    expect(submitted.signatures.length).toBeGreaterThan(0);
    await app.close();
  });

  it('returns 502 when submission fails and 400 for a bad feePayerSeed', async () => {
    const { tx } = buildSignedTx();
    const submit = vi.fn(async () => {
      throw new Error('tx failed on-chain');
    });
    const app = buildServer({
      config: baseConfig(),
      clients: {
        guardrail: makeFakeGuardrail(),
        token: null,
        server: makeFakeRpcServer(async () => ({ events: [] })),
      },
      submit,
    });
    const badSeed = await app.inject({
      method: 'POST',
      url: '/api/relay',
      payload: { innerTxXdr: tx.toXDR(), feePayerSeed: 'SINVALID' },
    });
    expect(badSeed.statusCode).toBe(400);
    const failed = await app.inject({
      method: 'POST',
      url: '/api/relay',
      payload: { innerTxXdr: tx.toXDR() },
    });
    expect(failed.statusCode).toBe(502);
    expect(failed.json().error).toContain('tx failed on-chain');
    await app.close();
  });
});
