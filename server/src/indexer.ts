import { scValToNative, xdr } from '@stellar/stellar-sdk';
import { jsonSafe } from './serialize';

export interface IndexerEvent {
  id?: string;
  ledger: number;
  txHash?: string;
  topic: unknown;
  value: unknown;
  contractId?: string;
  ledgerClosedAt?: string;
  inSuccessfulContractCall?: boolean;
}

export interface EventsServerLike {
  getEvents(request: {
    filters: Array<{ type: 'contract'; contractIds: string[] }>;
    startLedger: number;
    limit: number;
  }): Promise<{
    events: Array<{
      id?: string;
      ledger: number;
      txHash?: string;
      ledgerClosedAt?: string;
      contractId?: string | { toString(): string };
      topic?: xdr.ScVal[];
      value?: xdr.ScVal;
      inSuccessfulContractCall?: boolean;
    }>;
    latestLedger?: number;
    cursor?: string;
  }>;
}

/** Decode a single ScVal to a JSON-safe native value, falling back to base64 XDR. */
export function decodeScVal(val: xdr.ScVal | undefined | null): unknown {
  if (val === undefined || val === null) return null;
  try {
    return jsonSafe(scValToNative(val));
  } catch {
    try {
      return val.toXDR('base64');
    } catch {
      return null;
    }
  }
}

/** Decode an RPC event into a JSON-safe `{ ledger, txHash, topic, value }` summary. */
export function decodeEventSummary(event: {
  id?: string;
  ledger: number;
  txHash?: string;
  ledgerClosedAt?: string;
  contractId?: string | { toString(): string };
  topic?: xdr.ScVal[];
  value?: xdr.ScVal;
  inSuccessfulContractCall?: boolean;
}): IndexerEvent {
  const summary: IndexerEvent = {
    ledger: event.ledger,
    txHash: event.txHash ?? '',
    topic: Array.isArray(event.topic) ? event.topic.map((t) => decodeScVal(t)) : [],
    value: decodeScVal(event.value),
  };
  if (event.id !== undefined) summary.id = event.id;
  if (event.ledgerClosedAt !== undefined) summary.ledgerClosedAt = event.ledgerClosedAt;
  if (event.inSuccessfulContractCall !== undefined) {
    summary.inSuccessfulContractCall = event.inSuccessfulContractCall;
  }
  if (event.contractId !== undefined && event.contractId !== null) {
    summary.contractId =
      typeof event.contractId === 'string' ? event.contractId : event.contractId.toString();
  }
  return summary;
}

export interface CreateIndexerOptions {
  server: EventsServerLike;
  contractId: string;
  onEvent: (event: IndexerEvent) => void | Promise<void>;
  startLedger?: number;
  pollMs?: number;
  limit?: number;
  onError?: (err: unknown) => void;
}

export interface Indexer {
  start(): void;
  stop(): void;
  /** Run a single poll cycle (never throws; RPC errors are passed to onError). */
  pollOnce(): Promise<void>;
  cursor(): number;
  isRunning(): boolean;
}

const DEFAULT_POLL_MS = 5_000;
const DEFAULT_LIMIT = 100;

/**
 * Lightweight Soroban contract-event poller. Calls `server.getEvents` filtered
 * to one contract, advances the ledger cursor, and forwards decoded events.
 * Transient RPC failures are reported through `onError` and retried on the
 * next tick instead of crashing the process.
 */
export function createIndexer(options: CreateIndexerOptions): Indexer {
  const { server, contractId, onEvent, onError } = options;
  const pollMs = options.pollMs ?? DEFAULT_POLL_MS;
  const limit = options.limit ?? DEFAULT_LIMIT;
  let cursorValue = options.startLedger ?? 1;
  let timer: ReturnType<typeof setInterval> | undefined;
  let inFlight = false;

  async function pollOnce(): Promise<void> {
    if (inFlight) return;
    inFlight = true;
    try {
      const requestLedger = cursorValue;
      const response = await server.getEvents({
        filters: [{ type: 'contract', contractIds: [contractId] }],
        startLedger: requestLedger,
        limit,
      });
      const events = response.events ?? [];
      for (const raw of events) {
        await onEvent(decodeEventSummary(raw));
      }
      let nextCursor = cursorValue;
      if (typeof response.latestLedger === 'number' && response.latestLedger >= 0) {
        nextCursor = Math.max(nextCursor, response.latestLedger + 1);
      }
      for (const raw of events) {
        if (typeof raw.ledger === 'number') {
          nextCursor = Math.max(nextCursor, raw.ledger + 1);
        }
      }
      cursorValue = nextCursor;
    } catch (err) {
      if (onError) {
        try {
          onError(err);
        } catch {
          // never let the error hook break the poller
        }
      }
    } finally {
      inFlight = false;
    }
  }

  return {
    start() {
      if (timer) return;
      void pollOnce();
      timer = setInterval(() => {
        void pollOnce();
      }, pollMs);
    },
    stop() {
      if (timer) {
        clearInterval(timer);
        timer = undefined;
      }
    },
    pollOnce,
    cursor: () => cursorValue,
    isRunning: () => timer !== undefined,
  };
}
