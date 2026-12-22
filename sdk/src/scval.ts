import { nativeToScVal, xdr, Address, scValToNative } from '@stellar/stellar-sdk';

/** ScVal encoders for every argument type Guardrail uses. */
export const scv = {
  addr: (g: string): xdr.ScVal => new Address(g).toScVal(),
  i128: (n: bigint): xdr.ScVal => nativeToScVal(n, { type: 'i128' }),
  u64: (n: bigint | number): xdr.ScVal => nativeToScVal(BigInt(n), { type: 'u64' }),
  u32: (n: number): xdr.ScVal => nativeToScVal(n, { type: 'u32' }),
  bool: (b: boolean): xdr.ScVal => nativeToScVal(b, { type: 'bool' }),
  str: (s: string): xdr.ScVal => nativeToScVal(s, { type: 'string' }),
  vecAddr: (gs: string[]): xdr.ScVal =>
    xdr.ScVal.scvVec(gs.map((g) => new Address(g).toScVal())),
  void: (): xdr.ScVal => xdr.ScVal.scvVoid(),
};

/** `scValToNative` but tolerant of Maps and nested bigints. */
export function toNative<T = unknown>(val: xdr.ScVal | undefined | null): T {
  if (!val) return undefined as unknown as T;
  const raw = scValToNative(val) as unknown;
  return normalize(raw) as T;
}

function normalize(v: unknown): unknown {
  if (v instanceof Map) {
    const out: Record<string, unknown> = {};
    for (const [k, val] of v.entries()) out[String(k)] = normalize(val);
    return out;
  }
  if (Array.isArray(v)) return v.map(normalize);
  if (typeof v === 'object' && v !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = normalize(val);
    return out;
  }
  return v;
}

/** Soroban structs use snake_case fields; expose camelCase to the app. */
export function camel<T>(obj: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
    out[key] = normalize(v);
  }
  return out as T;
}

export function asBigInt(v: unknown): bigint {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number') return BigInt(Math.trunc(v));
  if (typeof v === 'string') return BigInt(v);
  return 0n;
}

export function asNumber(v: unknown): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'string') return Number(v);
  return 0;
}

export function asBool(v: unknown): boolean {
  return v === true;
}

export function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.map(String) : [];
}
