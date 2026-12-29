import { describe, it, expect, vi } from 'vitest';
import { nativeToScVal, xdr } from '@stellar/stellar-sdk';

import {
  createIndexer,
  decodeEventSummary,
  type EventsServerLike,
  type IndexerEvent,
} from '../src/indexer';

const CONTRACT_ID = 'CBXDUQIFG7MUQ3B7ZKI7WEHHYKNAH7DPE5XDOMHJIAS5SV4W5N5LPIBL';

function makeEvent(ledger: number, txHash: string) {
  return {
    id: `evt-${ledger}`,
    ledger,
    txHash,
    ledgerClosedAt: '2026-12-29T00:00:00Z',
    contractId: CONTRACT_ID,
    topic: [
      nativeToScVal('spend', { type: 'symbol' }),
      nativeToScVal('policy', { type: 'symbol' }),
    ],
    value: nativeToScVal(1234, { type: 'u32' }),
    inSuccessfulContractCall: true,
  };
}

describe('decodeEventSummary', () => {
  it('decodes topics and values into JSON-safe summaries', () => {
    const summary = decodeEventSummary(makeEvent(42, 'abc') as never);
    expect(summary).toMatchObject({
      ledger: 42,
      txHash: 'abc',
      topic: ['spend', 'policy'],
      value: 1234,
    });
    // Ensure JSON.stringify works (no bigint left behind).
    expect(() => JSON.stringify(summary)).not.toThrow();
  });

  it('decodes bigint i128 values as strings and falls back to base64 when needed', () => {
    const i128 = nativeToScVal(9_000_000_000_000_000_000n, { type: 'i128' });
    const summary = decodeEventSummary({
      ledger: 7,
      txHash: 'h',
      topic: [i128],
      value: xdr.ScVal.scvVoid(),
    });
    expect(summary.topic).toEqual(['9000000000000000000']);
    expect(() => JSON.stringify(summary)).not.toThrow();
  });
});

describe('createIndexer', () => {
  it('polls getEvents for the contract, emits decoded events, and advances the cursor', async () => {
    const requests: Array<Parameters<EventsServerLike['getEvents']>[0]> = [];
    const server: EventsServerLike = {
      getEvents: vi.fn(async (request) => {
        requests.push(request);
        if (requests.length === 1) {
          return {
            events: [makeEvent(10, 'tx-a'), makeEvent(11, 'tx-b')],
            latestLedger: 15,
            cursor: 'c1',
          };
        }
        return { events: [], latestLedger: 20, cursor: 'c2' };
      }),
    };
    const seen: IndexerEvent[] = [];
    const indexer = createIndexer({
      server,
      contractId: CONTRACT_ID,
      onEvent: (ev) => {
        seen.push(ev);
      },
      startLedger: 5,
      pollMs: 1000,
    });

    await indexer.pollOnce();
    expect(requests[0]).toEqual({
      filters: [{ type: 'contract', contractIds: [CONTRACT_ID] }],
      startLedger: 5,
      limit: 100,
    });
    expect(seen).toHaveLength(2);
    expect(seen[0]).toMatchObject({ ledger: 10, txHash: 'tx-a', topic: ['spend', 'policy'], value: 1234 });
    expect(indexer.cursor()).toBe(16);

    await indexer.pollOnce();
    expect(requests[1].startLedger).toBe(16);
    expect(indexer.cursor()).toBe(21);
    expect(seen).toHaveLength(2);
  });

  it('tolerates transient RPC errors and keeps polling with the same cursor', async () => {
    let calls = 0;
    const server: EventsServerLike = {
      getEvents: vi.fn(async () => {
        calls += 1;
        if (calls === 1) throw new Error('temporary rpc failure');
        return { events: [makeEvent(3, 'tx-c')], latestLedger: 4 };
      }),
    };
    const errors: unknown[] = [];
    const seen: IndexerEvent[] = [];
    const indexer = createIndexer({
      server,
      contractId: CONTRACT_ID,
      onEvent: (ev) => {
        seen.push(ev);
      },
      startLedger: 1,
      onError: (err) => {
        errors.push(err);
      },
    });

    await expect(indexer.pollOnce()).resolves.toBeUndefined();
    expect(errors).toHaveLength(1);
    expect(indexer.cursor()).toBe(1);
    expect(seen).toHaveLength(0);

    await indexer.pollOnce();
    expect(seen).toHaveLength(1);
    expect(indexer.cursor()).toBe(5);
  });

  it('starts and stops polling, and runs a poll immediately on start', async () => {
    const getEvents = vi.fn(async () => ({ events: [], latestLedger: 1 }));
    const indexer = createIndexer({
      server: { getEvents },
      contractId: CONTRACT_ID,
      onEvent: () => {},
      startLedger: 1,
      pollMs: 5,
    });
    expect(indexer.isRunning()).toBe(false);
    indexer.start();
    expect(indexer.isRunning()).toBe(true);
    // immediate poll plus at least one interval tick
    await new Promise((resolve) => setTimeout(resolve, 30));
    indexer.stop();
    expect(indexer.isRunning()).toBe(false);
    const callsAtStop = getEvents.mock.calls.length;
    expect(callsAtStop).toBeGreaterThanOrEqual(2);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(getEvents.mock.calls.length).toBe(callsAtStop);
  });

  it('does not let onEvent failures crash the poller', async () => {
    const server: EventsServerLike = {
      getEvents: vi.fn(async () => ({ events: [makeEvent(2, 'tx-d')], latestLedger: 2 })),
    };
    const errors: unknown[] = [];
    const indexer = createIndexer({
      server,
      contractId: CONTRACT_ID,
      onEvent: () => {
        throw new Error('handler boom');
      },
      startLedger: 1,
      onError: (err) => {
        errors.push(err);
      },
    });
    await expect(indexer.pollOnce()).resolves.toBeUndefined();
    expect(errors).toHaveLength(1);
  });
});
