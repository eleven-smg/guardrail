import { TESTNET } from './constants';

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function retry<T>(fn: () => Promise<T>, opts: { attempts?: number; baseDelay?: number; label?: string } = {}): Promise<T> {
  const attempts = opts.attempts ?? 5;
  const base = opts.baseDelay ?? 700;
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      last = err;
      if (i < attempts - 1) await sleep(base * Math.pow(2, i));
    }
  }
  throw last;
}

/** Ask Friendbot for 10,000 test XLM. Returns true when the account exists afterwards. */
export async function fundWithFriendbot(address: string): Promise<boolean> {
  try {
    const res = await fetch(`${TESTNET.friendbotUrl}/?addr=${encodeURIComponent(address)}`);
    if (res.ok) return true;
    // "createAccountAlreadyExist" is fine — the account is funded.
    const text = await res.text();
    return /already|exist/i.test(text);
  } catch {
    return false;
  }
}

/** Fund an account if it is not on the network yet. Idempotent and retried. */
export async function ensureFunded(address: string, opts: { attempts?: number } = {}): Promise<boolean> {
  if (await accountExists(address)) return true;
  const attempts = opts.attempts ?? 6;
  for (let i = 0; i < attempts; i++) {
    const ok = await fundWithFriendbot(address);
    if (ok && (await accountExists(address))) return true;
    await sleep(1500 + i * 1200);
  }
  return accountExists(address);
}

export async function accountExists(address: string): Promise<boolean> {
  try {
    const res = await fetch(`${TESTNET.horizonUrl}/accounts/${address}`);
    return res.ok;
  } catch {
    return false;
  }
}

export async function getXlmBalance(address: string): Promise<string> {
  try {
    const res = await fetch(`${TESTNET.horizonUrl}/accounts/${address}`);
    if (!res.ok) return '0';
    const json = (await res.json()) as { balances?: Array<{ asset_type: string; balance: string }> };
    const native = json.balances?.find((b) => b.asset_type === 'native');
    return native?.balance ?? '0';
  } catch {
    return '0';
  }
}
