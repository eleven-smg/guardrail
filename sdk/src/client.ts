import {
  Account,
  BASE_FEE,
  Contract,
  Keypair,
  Transaction,
  TransactionBuilder,
  rpc,
  xdr,
} from '@stellar/stellar-sdk';

import { TESTNET } from './constants';
import { ContractRejection, parseErrorCode } from './errors';
import { scv, toNative, asBigInt, asBool, asNumber, asStringArray } from './scval';
import type {
  CreatePolicyArgs,
  Plan,
  Policy,
  PolicyStatus,
  Stats,
  Subscription,
  TxResult,
  UpdatePolicyArgs,
} from './types';

export interface ClientConfig {
  contractId: string;
  tokenId?: string;
  rpcUrl?: string;
  networkPassphrase?: string;
  /** Account used as the simulation source for read-only calls. */
  readSource?: string;
}

type SimSuccess = rpc.Api.SimulateTransactionSuccessResponse;

const CONTRACT_ERROR_RE = /Error\(Contract,\s*#\d+\)/;

/** Guardrail methods whose only possible source of error codes 3/4 is the TUSD token transfer. */
const TOKEN_TRANSFER_METHODS = new Set(['fund_policy', 'spend', 'withdraw', 'revoke_policy']);
const TOKEN_COLLIDING_CODES = new Set([3, 4]);

function rejectionFrom(raw: string, method?: string): ContractRejection {
  const code = parseErrorCode(raw);
  const namespace =
    method && TOKEN_TRANSFER_METHODS.has(method) && code !== undefined && TOKEN_COLLIDING_CODES.has(code)
      ? 'token'
      : 'guardrail';
  return new ContractRejection(raw, code, namespace);
}

function isSimError(sim: rpc.Api.SimulateTransactionResponse): sim is rpc.Api.SimulateTransactionErrorResponse {
  return typeof (rpc.Api as unknown as { isSimulationError?: (s: unknown) => boolean }).isSimulationError === 'function'
    ? rpc.Api.isSimulationError(sim)
    : Boolean((sim as { error?: string }).error);
}

export class GuardrailClient {
  readonly server: rpc.Server;
  readonly contract: Contract;
  readonly tokenId?: string;
  readonly networkPassphrase: string;
  private readSource?: string;
  private accountCache = new Map<string, { account: Awaited<ReturnType<rpc.Server['getAccount']>>; at: number }>();

  constructor(cfg: ClientConfig) {
    this.server = new rpc.Server(cfg.rpcUrl ?? TESTNET.rpcUrl);
    this.contract = new Contract(cfg.contractId);
    this.tokenId = cfg.tokenId;
    this.networkPassphrase = cfg.networkPassphrase ?? TESTNET.networkPassphrase;
    this.readSource = cfg.readSource;
  }

  setReadSource(source: string) {
    this.readSource = source;
  }

  // --------------------------------------------------------------- primitives

  private async sourceAccount(source: string) {
    const cached = this.accountCache.get(source);
    const now = Date.now();
    if (cached && now - cached.at < 5_000) {
      // TransactionBuilder mutates the Account sequence in place, so never hand
      // out the cached instance — otherwise a read followed by a prepare would
      // build the next tx with sequence +2 and fail with tx_bad_seq.
      return new Account(cached.account.accountId(), cached.account.sequenceNumber());
    }
    const account = await this.server.getAccount(source);
    this.accountCache.set(source, { account, at: now });
    return new Account(account.accountId(), account.sequenceNumber());
  }

  private invalidate(source: string) {
    this.accountCache.delete(source);
  }

  /** Read-only call: simulate and decode the return value. */
  async read<T>(method: string, args: xdr.ScVal[] = [], source?: string): Promise<T> {
    const src = source ?? this.readSource;
    if (!src) throw new Error('GuardrailClient: a read source account is required');
    const account = await this.sourceAccount(src);
    const tx = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(30)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (isSimError(sim)) throw rejectionFrom(sim.error);
    const retval = (sim as SimSuccess).result?.retval;
    return toNative<T>(retval);
  }

  /**
   * Build an assembled, unsigned transaction. Throws ContractRejection when the
   * live chain state would reject it — this is how Guardrail proves a rule
   * before anything is submitted.
   */
  async prepare(method: string, args: xdr.ScVal[], source: string): Promise<Transaction> {
    const account = await this.sourceAccount(source);
    const op = this.contract.call(method, ...args);
    const tx = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(op)
      .setTimeout(180)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (isSimError(sim)) throw rejectionFrom(sim.error, method);
    const success = sim as SimSuccess;

    const rpcAny = rpc as unknown as {
      assembleTransaction?: (tx: Transaction, sim: SimSuccess) => TransactionBuilder;
    };
    if (typeof rpcAny.assembleTransaction === 'function') {
      return rpcAny.assembleTransaction(tx, success).build();
    }

    // Manual assembly (stable Soroban recipe): resource fee + soroban data.
    const minResourceFee = BigInt(success.minResourceFee ?? '0');
    const fee = (BigInt(BASE_FEE) + minResourceFee).toString();
    return new TransactionBuilder(account, { fee, networkPassphrase: this.networkPassphrase })
      .addOperation(op)
      .setSorobanData(success.transactionData.build())
      .setTimeout(180)
      .build();
  }

  /** Sign an assembled transaction with a local keypair. */
  sign(tx: Transaction, signer: Keypair): Transaction {
    tx.sign(signer);
    return tx;
  }

  /** Submit a signed transaction and poll until it is included in a ledger. */
  async submit(signed: Transaction, opts: { timeoutMs?: number } = {}): Promise<TxResult> {
    const timeout = opts.timeoutMs ?? 45_000;
    const source = signed.source;
    try {
      const res = await this.server.sendTransaction(signed);
      if (res.status === 'ERROR') {
        const raw = res.errorResult?.toXDR('base64') ?? 'Transaction submission failed';
        throw rejectionFrom(raw);
      }
      const hash = res.hash;
      const started = Date.now();
      while (Date.now() - started < timeout) {
        const tx = await this.server.getTransaction(hash);
        if (tx.status === 'SUCCESS') {
          return {
            hash,
            value: tx.returnValue ? toNative(tx.returnValue) : undefined,
            ledger: (tx as { ledger?: number }).ledger,
          };
        }
        if (tx.status === 'FAILED') {
          const raw = tx.resultXdr ? tx.resultXdr.toXDR('base64') : 'Transaction failed on-chain';
          throw rejectionFrom(raw);
        }
        await new Promise((r) => setTimeout(r, 350));
      }
      throw new Error(`Transaction ${hash} was not confirmed within ${timeout}ms`);
    } finally {
      // The cached account sequence is now stale; force a fresh lookup next time.
      if (source) this.invalidate(source);
    }
  }

  async signAndSend(tx: Transaction, signer: Keypair): Promise<TxResult> {
    const signed = this.sign(tx, signer);
    const result = await this.submit(signed);
    this.invalidate(signer.publicKey());
    return result;
  }

  // ------------------------------------------------------------------ policies

  async getPolicy(id: bigint, source?: string): Promise<Policy> {
    const raw = await this.read<Record<string, unknown>>('get_policy', [scv.u64(id)], source);
    return mapPolicy(raw);
  }

  async getPolicyStatus(id: bigint, source?: string): Promise<PolicyStatus> {
    const raw = await this.read<Record<string, unknown>>('policy_status', [scv.u64(id)], source);
    return {
      paused: asBool(raw.paused),
      revoked: asBool(raw.revoked),
      expired: asBool(raw.expired),
      perTxCap: asBigInt(raw.per_tx_cap),
      periodCap: asBigInt(raw.period_cap),
      periodSpent: asBigInt(raw.period_spent),
      remainingPeriod: asBigInt(raw.remaining_period),
      remainingTx: asBigInt(raw.remaining_tx),
      balance: asBigInt(raw.balance),
      periodEndsAt: asNumber(raw.period_ends_at),
      expiresAt: asNumber(raw.expires_at),
      spendCount: asNumber(raw.spend_count),
    };
  }

  async listPolicies(owner: string, source?: string): Promise<Policy[]> {
    const raw = await this.read<Record<string, unknown>[]>('list_policies', [scv.addr(owner)], source);
    return (raw ?? []).map(mapPolicy);
  }

  async listSubjectPolicies(subject: string, source?: string): Promise<Policy[]> {
    const raw = await this.read<Record<string, unknown>[]>('list_subject_policies', [scv.addr(subject)], source);
    return (raw ?? []).map(mapPolicy);
  }

  async canSpend(policyId: bigint, merchant: string, amount: bigint, source?: string): Promise<boolean> {
    return this.read<boolean>('can_spend', [scv.u64(policyId), scv.addr(merchant), scv.i128(amount)], source);
  }

  prepareCreatePolicy(args: CreatePolicyArgs, source: string): Promise<Transaction> {
    return this.prepare(
      'create_policy',
      [
        scv.addr(args.owner),
        scv.addr(args.subject),
        scv.addr(args.token),
        scv.str(args.label),
        scv.i128(args.perTxCap),
        scv.i128(args.periodCap),
        scv.u64(args.periodSeconds),
        scv.bool(args.allowAllMerchants),
        scv.vecAddr(args.allowlist),
        scv.u64(args.expiresAt),
      ],
      source,
    );
  }

  prepareUpdatePolicy(args: UpdatePolicyArgs, source: string): Promise<Transaction> {
    return this.prepare(
      'update_policy',
      [
        scv.addr(args.owner),
        scv.u64(args.policyId),
        scv.str(args.label),
        scv.i128(args.perTxCap),
        scv.i128(args.periodCap),
        scv.u64(args.periodSeconds),
        scv.bool(args.allowAllMerchants),
        scv.vecAddr(args.allowlist),
        scv.u64(args.expiresAt),
      ],
      source,
    );
  }

  preparePause(policyId: bigint, owner: string): Promise<Transaction> {
    return this.prepare('pause_policy', [scv.addr(owner), scv.u64(policyId)], owner);
  }

  prepareResume(policyId: bigint, owner: string): Promise<Transaction> {
    return this.prepare('resume_policy', [scv.addr(owner), scv.u64(policyId)], owner);
  }

  prepareRevoke(policyId: bigint, owner: string): Promise<Transaction> {
    return this.prepare('revoke_policy', [scv.addr(owner), scv.u64(policyId)], owner);
  }

  prepareFund(policyId: bigint, from: string, amount: bigint): Promise<Transaction> {
    return this.prepare('fund_policy', [scv.addr(from), scv.u64(policyId), scv.i128(amount)], from);
  }

  prepareWithdraw(policyId: bigint, owner: string, amount: bigint): Promise<Transaction> {
    return this.prepare('withdraw', [scv.addr(owner), scv.u64(policyId), scv.i128(amount)], owner);
  }

  prepareSpend(policyId: bigint, subject: string, merchant: string, amount: bigint): Promise<Transaction> {
    return this.prepare(
      'spend',
      [scv.addr(subject), scv.u64(policyId), scv.addr(merchant), scv.i128(amount)],
      subject,
    );
  }

  // ------------------------------------------------------------- subscriptions

  async getPlan(id: bigint, source?: string): Promise<Plan> {
    const raw = await this.read<Record<string, unknown>>('get_plan', [scv.u64(id)], source);
    return mapPlan(raw);
  }

  async listPlans(merchant: string, source?: string): Promise<Plan[]> {
    const raw = await this.read<Record<string, unknown>[]>('list_plans', [scv.addr(merchant)], source);
    return (raw ?? []).map(mapPlan);
  }

  async getSubscription(id: bigint, source?: string): Promise<Subscription> {
    const raw = await this.read<Record<string, unknown>>('get_subscription', [scv.u64(id)], source);
    return mapSubscription(raw);
  }

  async listSubscriptions(subscriber: string, source?: string): Promise<Subscription[]> {
    const raw = await this.read<Record<string, unknown>[]>('list_subscriptions', [scv.addr(subscriber)], source);
    return (raw ?? []).map(mapSubscription);
  }

  async listPlanSubs(planId: bigint, source?: string): Promise<Subscription[]> {
    const raw = await this.read<Record<string, unknown>[]>('list_plan_subs', [scv.u64(planId)], source);
    return (raw ?? []).map(mapSubscription);
  }

  async isDue(subId: bigint, source?: string): Promise<boolean> {
    return this.read<boolean>('is_due', [scv.u64(subId)], source);
  }

  async stats(source?: string): Promise<Stats> {
    const raw = await this.read<Record<string, unknown>>('stats', [], source);
    return {
      policies: asBigInt(raw.policies),
      plans: asBigInt(raw.plans),
      subscriptions: asBigInt(raw.subscriptions),
      volume: asBigInt(raw.volume),
      paused: asBool(raw.paused),
    };
  }

  prepareCreatePlan(merchant: string, token: string, name: string, price: bigint, periodSeconds: number): Promise<Transaction> {
    return this.prepare(
      'create_plan',
      [scv.addr(merchant), scv.addr(token), scv.str(name), scv.i128(price), scv.u64(periodSeconds)],
      merchant,
    );
  }

  prepareUpdatePlan(merchant: string, planId: bigint, price: bigint, periodSeconds: number, active: boolean): Promise<Transaction> {
    return this.prepare(
      'update_plan',
      [scv.addr(merchant), scv.u64(planId), scv.i128(price), scv.u64(periodSeconds), scv.bool(active)],
      merchant,
    );
  }

  prepareSubscribe(subscriber: string, planId: bigint, policyId: bigint): Promise<Transaction> {
    return this.prepare('subscribe', [scv.addr(subscriber), scv.u64(planId), scv.u64(policyId)], subscriber);
  }

  prepareCharge(merchant: string, subId: bigint): Promise<Transaction> {
    return this.prepare('charge', [scv.addr(merchant), scv.u64(subId)], merchant);
  }

  preparePauseSubscription(caller: string, subId: bigint): Promise<Transaction> {
    return this.prepare('pause_subscription', [scv.addr(caller), scv.u64(subId)], caller);
  }

  prepareResumeSubscription(caller: string, subId: bigint): Promise<Transaction> {
    return this.prepare('resume_subscription', [scv.addr(caller), scv.u64(subId)], caller);
  }

  prepareCancelSubscription(caller: string, subId: bigint): Promise<Transaction> {
    return this.prepare('cancel_subscription', [scv.addr(caller), scv.u64(subId)], caller);
  }

  // --------------------------------------------------------------------- misc

  async version(source?: string): Promise<string> {
    return this.read<string>('version', [], source);
  }

  async contractPaused(source?: string): Promise<boolean> {
    return this.read<boolean>('stats', [], source).then((s) => Boolean((s as unknown as Stats).paused));
  }
}

// ------------------------------------------------------------------- mappers

export function mapPolicy(raw: Record<string, unknown>): Policy {
  return {
    id: asBigInt(raw.id),
    owner: String(raw.owner ?? ''),
    subject: String(raw.subject ?? ''),
    token: String(raw.token ?? ''),
    label: String(raw.label ?? ''),
    perTxCap: asBigInt(raw.per_tx_cap),
    periodCap: asBigInt(raw.period_cap),
    periodSeconds: asNumber(raw.period_seconds),
    periodStart: asNumber(raw.period_start),
    periodSpent: asBigInt(raw.period_spent),
    totalSpent: asBigInt(raw.total_spent),
    spendCount: asNumber(raw.spend_count),
    allowAllMerchants: asBool(raw.allow_all_merchants),
    allowlist: asStringArray(raw.allowlist),
    expiresAt: asNumber(raw.expires_at),
    paused: asBool(raw.paused),
    revoked: asBool(raw.revoked),
    createdAt: asNumber(raw.created_at),
    balance: asBigInt(raw.balance),
  };
}

export function mapPlan(raw: Record<string, unknown>): Plan {
  return {
    id: asBigInt(raw.id),
    merchant: String(raw.merchant ?? ''),
    token: String(raw.token ?? ''),
    name: String(raw.name ?? ''),
    price: asBigInt(raw.price),
    periodSeconds: asNumber(raw.period_seconds),
    active: asBool(raw.active),
    subscriberCount: asNumber(raw.subscriber_count),
    createdAt: asNumber(raw.created_at),
  };
}

export function mapSubscription(raw: Record<string, unknown>): Subscription {
  return {
    id: asBigInt(raw.id),
    planId: asBigInt(raw.plan_id),
    policyId: asBigInt(raw.policy_id),
    subscriber: String(raw.subscriber ?? ''),
    merchant: String(raw.merchant ?? ''),
    token: String(raw.token ?? ''),
    amount: asBigInt(raw.amount),
    active: asBool(raw.active),
    paused: asBool(raw.paused),
    lastChargedAt: asNumber(raw.last_charged_at),
    nextChargeAt: asNumber(raw.next_charge_at),
    chargeCount: asNumber(raw.charge_count),
    totalCharged: asBigInt(raw.total_charged),
    createdAt: asNumber(raw.created_at),
  };
}

export { CONTRACT_ERROR_RE };
