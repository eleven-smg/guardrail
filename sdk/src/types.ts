/** Contract-facing types, normalized to JS-friendly values (amounts as bigint). */

export interface Policy {
  id: bigint;
  owner: string;
  subject: string;
  token: string;
  label: string;
  perTxCap: bigint;
  periodCap: bigint;
  periodSeconds: number;
  periodStart: number;
  periodSpent: bigint;
  totalSpent: bigint;
  spendCount: number;
  allowAllMerchants: boolean;
  allowlist: string[];
  expiresAt: number;
  paused: boolean;
  revoked: boolean;
  createdAt: number;
  balance: bigint;
}

export interface PolicyStatus {
  paused: boolean;
  revoked: boolean;
  expired: boolean;
  perTxCap: bigint;
  periodCap: bigint;
  periodSpent: bigint;
  remainingPeriod: bigint;
  remainingTx: bigint;
  balance: bigint;
  periodEndsAt: number;
  expiresAt: number;
  spendCount: number;
}

export interface Plan {
  id: bigint;
  merchant: string;
  token: string;
  name: string;
  price: bigint;
  periodSeconds: number;
  active: boolean;
  subscriberCount: number;
  createdAt: number;
}

export interface Subscription {
  id: bigint;
  planId: bigint;
  policyId: bigint;
  subscriber: string;
  merchant: string;
  token: string;
  amount: bigint;
  active: boolean;
  paused: boolean;
  lastChargedAt: number;
  nextChargeAt: number;
  chargeCount: number;
  totalCharged: bigint;
  createdAt: number;
}

export interface Stats {
  policies: bigint;
  plans: bigint;
  subscriptions: bigint;
  volume: bigint;
  paused: boolean;
}

export interface CreatePolicyArgs {
  owner: string;
  subject: string;
  token: string;
  label: string;
  perTxCap: bigint;
  periodCap: bigint;
  periodSeconds: number;
  allowAllMerchants: boolean;
  allowlist: string[];
  expiresAt: number;
}

export interface UpdatePolicyArgs extends Omit<CreatePolicyArgs, 'owner' | 'subject' | 'token'> {
  owner: string;
  policyId: bigint;
}

export interface TxResult {
  hash: string;
  /** Decoded contract return value, if any. */
  value: unknown;
  ledger?: number;
}

export interface Rejection {
  code: number;
  name: string;
  message: string;
  hint: string;
  raw: string;
}
