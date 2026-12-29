import {
  ContractRejection,
  GuardrailClient,
  Keypair,
  TokenClient,
  explainError,
  type ErrorNamespace,
  type Plan,
  type Policy,
  type PolicyStatus,
  type Stats,
  type Subscription,
  type Transaction,
  type TxResult,
} from '@guardrail/sdk';
import { useSyncExternalStore } from 'react';

import { toast } from '../components/ui';
import { config } from './config';
import { store, type ActivityItem, type Actor, type ActorId } from './store';

export const guardrail = new GuardrailClient({
  contractId: config.contractId,
  tokenId: config.tokenId,
  rpcUrl: config.rpcUrl,
  networkPassphrase: config.networkPassphrase,
  readSource: config.admin || undefined,
});

export const token = new TokenClient({
  tokenId: config.tokenId,
  rpcUrl: config.rpcUrl,
  networkPassphrase: config.networkPassphrase,
  source: config.admin || '',
});

export function setReadSource(address?: string) {
  if (!address) return;
  guardrail.setReadSource(address);
  token.setSource(address);
}

// --------------------------------------------------------------- transactions

export interface RunMeta {
  actorId: ActorId | 'system';
  kind: ActivityItem['kind'];
  title: string;
  detail: string;
  amount?: string;
  policyId?: string;
  merchantId?: string;
}

export class TxError extends Error {
  readonly info: AppErrorInfo;
  readonly hash?: string;
  constructor(message: string, info: AppErrorInfo, hash?: string) {
    super(message);
    this.info = info;
    this.hash = hash;
  }
}

export interface AppErrorInfo {
  code: number;
  name: string;
  message: string;
  hint: string;
  raw: string;
  namespace: ErrorNamespace;
}

export const NETWORK_ERROR_MESSAGE = 'Network error — check your connection and try again';

/** Transient connectivity / timeout failures from fetch, Soroban RPC or the network layer. */
const NETWORK_ERROR_RE =
  /failed to fetch|fetch failed|networkerror|network error|network request failed|load failed|econnrefused|econnreset|enotfound|etimedout|err_network|err_internet_disconnected|socket hang up|socket timeout|request time(?:d)? ?out|timed? ?out|timeout|aborted|status code (?:408|429|5\d\d)|bad gateway|service unavailable|gateway time-?out|temporarily unavailable/i;

/**
 * Turn any thrown value into a human-readable error description.
 * - Contract rejections keep their typed Guardrail / TUSD error name, code and hint.
 * - Network / timeout failures become a friendly connection message (never "Rejected #0").
 * - Everything else falls through to the SDK's explainError.
 */
export function explainTxError(err: unknown, namespace: ErrorNamespace = 'guardrail'): AppErrorInfo {
  if (err instanceof ContractRejection) {
    return {
      code: err.code,
      name: err.name,
      message: err.message,
      hint: err.hint,
      raw: err.raw,
      namespace: err.namespace,
    };
  }
  const raw = (err as Error)?.message ?? String(err);
  if (NETWORK_ERROR_RE.test(raw)) {
    return {
      code: 0,
      name: 'NetworkError',
      message: NETWORK_ERROR_MESSAGE,
      hint: 'Nothing was signed or submitted. Check your internet connection and try again.',
      raw,
      namespace,
    };
  }
  return explainError(raw, namespace);
}

/** What to show under the activity detail: friendly hints for known errors, raw snippet only for unknown RPC errors. */
function activityHint(info: AppErrorInfo): string {
  if (info.code === 0 && info.name === 'RpcError') return String(info.raw).slice(0, 500);
  return info.hint;
}

/**
 * Prepare → sign → submit, recording an activity entry with the real outcome.
 * Rejections that happen during simulation are surfaced with the contract error
 * code and never touch the ledger (that is how Soroban enforces rules).
 */
export async function runTx(make: (actor: Actor) => Promise<Transaction>, actor: Actor, meta: RunMeta): Promise<TxResult> {
  const activityId = store.addActivity({ ...meta, status: 'pending' });
  let tx: Transaction;
  try {
    tx = await make(actor);
  } catch (err) {
    const info = explainTxError(err);
    console.warn('runTx prepare rejected', meta.title, info);
    store.updateActivity(activityId, {
      status: 'rejected',
      code: info.code,
      errorName: info.name,
      hint: activityHint(info),
      detail: info.message,
      simulatedOnly: true,
    });
    throw new TxError(info.message, info);
  }

  try {
    const signed = guardrail.sign(tx, actorKey(actor));
    const res = await guardrail.submit(signed);
    store.updateActivity(activityId, { status: 'success', txHash: res.hash });
    return res;
  } catch (err) {
    const info = explainTxError(err);
    console.warn('runTx submit rejected', meta.title, info);
    store.updateActivity(activityId, {
      status: 'rejected',
      code: info.code,
      errorName: info.name,
      hint: activityHint(info),
      detail: info.message,
    });
    throw new TxError(info.message, info);
  }
}

function actorKey(actor: Actor) {
  return Keypair.fromSecret(actor.secret);
}

// ----------------------------------------------------------------- chain data

export interface ChainData {
  policies: Policy[];
  statuses: Record<string, PolicyStatus>;
  plans: Plan[];
  subs: Subscription[];
  planSubs: Record<string, Subscription[]>;
  stats?: Stats;
  balances: Record<string, bigint>;
  loading: boolean;
  error?: string;
  updatedAt: number;
}

const EMPTY_DATA: ChainData = {
  policies: [],
  statuses: {},
  plans: [],
  subs: [],
  planSubs: {},
  balances: {},
  loading: false,
  updatedAt: 0,
};

let chainData: ChainData = EMPTY_DATA;
const dataListeners = new Set<() => void>();
let inflight: Promise<void> | null = null;

function setData(patch: Partial<ChainData>) {
  chainData = { ...chainData, ...patch };
  for (const l of dataListeners) l();
}

export function useChainData(): ChainData {
  return useSyncExternalStore(
    (cb) => {
      dataListeners.add(cb);
      return () => dataListeners.delete(cb);
    },
    () => chainData,
    () => EMPTY_DATA,
  );
}

export async function refresh(): Promise<void> {
  if (!config.isConfigured) return;
  if (inflight) return inflight;
  const s = store.getState();
  const parent = s.actors.parent;
  const kid = s.actors.kid;
  const merchant = s.actors.merchant;
  if (!parent) return;

  setReadSource(parent.address);
  setData({ loading: true, error: undefined });

  inflight = (async () => {
    try {
      const [owned, subjectPolicies, plans, parentSubs, kidSubs, stats] = await Promise.all([
        guardrail.listPolicies(parent.address, parent.address).catch(() => [] as Policy[]),
        kid ? guardrail.listSubjectPolicies(kid.address, parent.address).catch(() => [] as Policy[]) : Promise.resolve([] as Policy[]),
        merchant ? guardrail.listPlans(merchant.address, parent.address).catch(() => [] as Plan[]) : Promise.resolve([] as Plan[]),
        guardrail.listSubscriptions(parent.address, parent.address).catch(() => [] as Subscription[]),
        kid
          ? guardrail.listSubscriptions(kid.address, parent.address).catch(() => [] as Subscription[])
          : Promise.resolve([] as Subscription[]),
        guardrail.stats(parent.address).catch(() => undefined),
      ]);

      // Subscriptions can be signed by the parent (owner) or by the subject
      // (e.g. Maya's book-budget plan), so merge both subscriber lists by id.
      const subById = new Map<string, Subscription>();
      for (const sub of [...parentSubs, ...kidSubs]) subById.set(sub.id.toString(), sub);
      const subs = [...subById.values()].sort((a, b) => Number(a.id - b.id));

      const byId = new Map<string, Policy>();
      for (const p of [...owned, ...subjectPolicies]) byId.set(p.id.toString(), p);
      const policies = [...byId.values()].sort((a, b) => Number(a.id - b.id));

      const statusEntries = await Promise.all(
        policies.map(async (p) => {
          try {
            return [p.id.toString(), await guardrail.getPolicyStatus(p.id, parent.address)] as const;
          } catch {
            return null;
          }
        }),
      );
      const statuses: Record<string, PolicyStatus> = {};
      for (const e of statusEntries) if (e) statuses[e[0]] = e[1];

      const planSubEntries = await Promise.all(
        plans.map(async (pl) => {
          try {
            return [pl.id.toString(), await guardrail.listPlanSubs(pl.id, parent.address)] as const;
          } catch {
            return [pl.id.toString(), [] as Subscription[]] as const;
          }
        }),
      );
      const planSubs: Record<string, Subscription[]> = {};
      for (const [k, v] of planSubEntries) planSubs[k] = v;

      const balanceEntries = await Promise.all(
        [parent, kid, merchant, s.actors.agent]
          .filter((a): a is Actor => Boolean(a))
          .map(async (a) => {
            try {
              return [a.id, await token.balance(a.address)] as const;
            } catch {
              return [a.id, 0n] as const;
            }
          }),
      );
      const balances: Record<string, bigint> = {};
      for (const [k, v] of balanceEntries) balances[k] = v;

      setData({
        policies,
        statuses,
        plans,
        subs,
        planSubs,
        stats,
        balances,
        loading: false,
        updatedAt: Date.now(),
      });
    } catch (err) {
      setData({ loading: false, error: (err as Error)?.message ?? String(err) });
    } finally {
      inflight = null;
    }
  })();

  return inflight;
}

/** Refresh after a write, with a short delay so the indexer/RPC catches up. */
export async function refreshSoon(delayMs = 900) {
  await new Promise((r) => setTimeout(r, delayMs));
  await refresh();
}

export function resetChainData() {
  setData(EMPTY_DATA);
}

/** Surface a failed transaction to the user without losing the contract reason. */
export function notifyTxError(err: unknown) {
  if (err instanceof TxError) {
    toast.error(err.info.message, err.info.hint);
    return;
  }
  const info = explainTxError(err);
  if (info.code > 0 || info.name === 'NetworkError' || info.name === 'AuthError' || info.name === 'AccountNotFound') {
    toast.error(info.message, info.hint);
    return;
  }
  toast.error('Transaction failed', String(info.raw).slice(0, 180));
}
