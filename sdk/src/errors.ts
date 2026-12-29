/** Contract error codes — must stay in sync with contracts/guardrail/src/errors.rs. */
export interface ErrorInfo {
  name: string;
  message: string;
  hint: string;
}

export const CONTRACT_ERRORS: Record<number, ErrorInfo> = {
  1: { name: 'NotAuthorized', message: 'Not authorized', hint: 'The signing account does not control this policy or subscription.' },
  2: { name: 'PolicyNotFound', message: 'Policy not found', hint: 'Check the policy id — it may not exist on this network.' },
  3: { name: 'PlanNotFound', message: 'Plan not found', hint: 'The merchant plan id does not exist.' },
  4: { name: 'SubscriptionNotFound', message: 'Subscription not found', hint: 'The subscription id does not exist.' },
  5: { name: 'InvalidAmount', message: 'Invalid amount', hint: 'Amounts must be greater than zero.' },
  6: { name: 'InvalidCaps', message: 'Invalid caps', hint: 'Caps must be positive and the per-purchase cap cannot exceed the period cap.' },
  7: { name: 'InvalidPeriod', message: 'Invalid period or expiry', hint: 'Periods must be between 1 hour and 366 days; expiry must be in the future.' },
  8: { name: 'PolicyPaused', message: 'Policy is paused', hint: 'The owner paused this policy. Resume it to allow spending.' },
  9: { name: 'PolicyRevoked', message: 'Policy revoked', hint: 'This policy was permanently revoked by its owner.' },
  10: { name: 'PolicyExpired', message: 'Policy expired', hint: 'The policy expiry date has passed. Create a new one or extend the expiry.' },
  11: { name: 'OverPerTxCap', message: 'Over the per-purchase cap', hint: 'Lower the amount, or ask the owner to raise the per-purchase cap.' },
  12: { name: 'OverPeriodCap', message: 'Over the remaining budget', hint: 'This period’s budget is used up. It resets automatically at the next period.' },
  13: { name: 'MerchantNotAllowed', message: 'Merchant not on the allowlist', hint: 'This policy only works at approved merchants.' },
  14: { name: 'InsufficientBalance', message: 'Not enough funds in the policy vault', hint: 'The owner needs to top up the policy.' },
  15: { name: 'NotPolicyOwner', message: 'Only the owner can do that', hint: 'Switch to the owner account to change this policy.' },
  16: { name: 'TokenMismatch', message: 'Token mismatch', hint: 'The plan and the policy use different tokens.' },
  17: { name: 'SubscriptionInactive', message: 'Subscription inactive', hint: 'This subscription was cancelled and cannot be charged again.' },
  18: { name: 'SubscriptionPaused', message: 'Subscription paused', hint: 'Resume the subscription before charging.' },
  19: { name: 'NotDue', message: 'Not due yet', hint: 'The next charge date has not arrived. Merchants cannot bill early.' },
  20: { name: 'PlanInactive', message: 'Plan inactive', hint: 'The merchant disabled this plan.' },
  21: { name: 'AlreadyRevoked', message: 'Already revoked', hint: 'This policy was already revoked.' },
  22: { name: 'NotSubscriber', message: 'Not the subscriber', hint: 'Only the subscriber or the policy owner can change this subscription.' },
  23: { name: 'ContractPaused', message: 'Contract is in emergency pause', hint: 'The Guardrail admin paused all spending. Withdrawals still work.' },
  24: { name: 'AlreadySubscribed', message: 'Already subscribed', hint: 'An active subscription already exists for this policy and plan.' },
};

/** TUSD (Test USDC) token error codes — must stay in sync with contracts/dusdc/src/lib.rs. */
export const TOKEN_ERRORS: Record<number, ErrorInfo> = {
  1: { name: 'NotAdmin', message: 'Token admin only', hint: 'Only the TUSD admin can perform this token action.' },
  2: { name: 'TokenInvalidAmount', message: 'Invalid token amount', hint: 'Token amounts must be greater than zero.' },
  3: { name: 'TokenInsufficientBalance', message: 'Not enough TUSD in the wallet', hint: 'Use the TUSD faucet (Judge Mode does this) to top up test USDC.' },
  4: { name: 'InsufficientAllowance', message: 'Token allowance too low', hint: 'Approve the spender for at least this amount first.' },
  5: { name: 'FaucetCooldown', message: 'Faucet cooldown is active', hint: 'Wait 60 seconds between TUSD faucet drips for the same address.' },
  6: { name: 'NegativeNotAllowed', message: 'Negative amount not allowed', hint: 'Amounts must be positive.' },
};

export type ErrorNamespace = 'guardrail' | 'token';

/**
 * Guardrail and TUSD share the same 1-based error-number space, and Soroban's
 * short HostError string does not say which contract threw. Pass the expected
 * namespace when the call can only come from that contract (e.g. a token
 * transfer inside `fund_policy`).
 */
export class ContractRejection extends Error {
  readonly code: number;
  readonly name: string;
  readonly hint: string;
  readonly raw: string;
  readonly namespace: ErrorNamespace;

  constructor(raw: string, code?: number, namespace: ErrorNamespace = 'guardrail') {
    const table = namespace === 'token' ? TOKEN_ERRORS : CONTRACT_ERRORS;
    const info = code ? table[code] : undefined;
    super(info?.message ?? 'Transaction would be rejected on-chain');
    this.raw = raw;
    this.code = code ?? 0;
    this.name = info?.name ?? 'Rejected';
    this.hint = info?.hint ?? 'The contract rejected this transaction. See the raw error for details.';
    this.namespace = namespace;
  }

  toJSON() {
    return { code: this.code, name: this.name, message: this.message, hint: this.hint, raw: this.raw, namespace: this.namespace };
  }
}

const CONTRACT_RE = /Error\(Contract,\s*#(\d+)\)/;

/** Extract a contract error code from a Soroban simulation/transaction error string. */
export function parseErrorCode(raw: string | undefined | null): number | undefined {
  if (!raw) return undefined;
  const m = CONTRACT_RE.exec(raw);
  if (m) return Number(m[1]);
  return undefined;
}

/** Human-readable explanation for any Soroban error string. */
export function explainError(
  raw: string | undefined | null,
  namespace: ErrorNamespace = 'guardrail',
): { code: number; name: string; message: string; hint: string; raw: string; namespace: ErrorNamespace } {
  const code = parseErrorCode(raw);
  if (code !== undefined) {
    const e = new ContractRejection(raw ?? '', code, namespace);
    return { code: e.code, name: e.name, message: e.message, hint: e.hint, raw: e.raw, namespace: e.namespace };
  }
  const text = raw ?? 'Unknown error';
  if (/Error\(Auth/.test(text)) {
    return { code: 0, name: 'AuthError', message: 'Signature check failed', hint: 'The transaction was not signed by the required account.', raw: text, namespace };
  }
  if (/Account not found|accountNotFound|not found/i.test(text)) {
    return { code: 0, name: 'AccountNotFound', message: 'Account not found on testnet', hint: 'Fund the account first (Judge Mode does this automatically).', raw: text, namespace };
  }
  return { code: 0, name: 'RpcError', message: text.slice(0, 200), hint: 'The network or contract rejected the call. Try again.', raw: text, namespace };
}
