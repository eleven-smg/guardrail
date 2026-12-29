import { describe, it, expect } from 'vitest'
import { nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk'
import { scv, toNative, camel, asBigInt, asNumber, asBool, asStringArray } from '../src/scval'

describe('scv encoders', () => {
  describe('addr', () => {
    it('encodes a valid address', () => {
      const result = scv.addr('GBRRRRJBHQLX57QEIZQRRPEXBWM6UJC5BN4UH3WOVT3SLY7V6EQ7LR7Z')
      expect(result).toBeInstanceOf(xdr.ScVal)
    })
    it('throws on invalid address string', () => {
      expect(() => scv.addr('GABC')).toThrow()
    })
  })

  describe('i128', () => {
    it('encodes a positive bigint round-trip', () => {
      const result = scv.i128(123n)
      expect(scValToNative(result)).toBe(123n)
    })
    it('encodes zero round-trip', () => {
      const result = scv.i128(0n)
      expect(scValToNative(result)).toBe(0n)
    })
    it('encodes a negative bigint round-trip', () => {
      const result = scv.i128(-456n)
      expect(scValToNative(result)).toBe(-456n)
    })
  })

  describe('u64', () => {
    it('encodes a number as u64 bigint round-trip', () => {
      const result = scv.u64(42)
      expect(scValToNative(result)).toBe(42n)
    })
    it('encodes a bigint round-trip', () => {
      const result = scv.u64(42n)
      expect(scValToNative(result)).toBe(42n)
    })
  })

  describe('u32', () => {
    it('encodes a number round-trip as number', () => {
      const result = scv.u32(42)
      expect(scValToNative(result)).toBe(42)
    })
    it('throws on value exceeding u32 max', () => {
      expect(() => scv.u32(2 ** 32)).toThrow()
    })
    it('throws on negative', () => {
      expect(() => scv.u32(-1)).toThrow()
    })
  })

  describe('bool', () => {
    it('encodes true round-trip', () => {
      const result = scv.bool(true)
      expect(scValToNative(result)).toBe(true)
    })
    it('encodes false round-trip', () => {
      const result = scv.bool(false)
      expect(scValToNative(result)).toBe(false)
    })
  })

  describe('str', () => {
    it('encodes a string round-trip', () => {
      const result = scv.str('hello')
      expect(scValToNative(result)).toBe('hello')
    })
  })

  describe('vecAddr', () => {
    it('encodes a vector of addresses using valid testnet addresses', () => {
      // Use addresses that the Address constructor accepts in stellar-sdk v17.5.0
      const result = scv.vecAddr(['GBRRRRJBHQLX57QEIZQRRPEXBWM6UJC5BN4UH3WOVT3SLY7V6EQ7LR7Z'])
      expect(result).toBeInstanceOf(xdr.ScVal)
    })
    it('encodes empty vector round-trip', () => {
      const result = scv.vecAddr([])
      expect(scValToNative(result)).toEqual([])
    })
  })
})

describe('toNative', () => {
  it('encodes i128 bigint through round-trip', () => {
    const raw = scv.i128(42n)
    expect(toNative<number>(raw)).toBe(42n)
  })
  it('encodes u64 bigint through round-trip', () => {
    const raw = scv.u64(100n)
    expect(toNative<number>(raw)).toBe(100n)
  })
  it('encodes void as null', () => {
    const raw = scv.void()
    expect(toNative(raw)).toBeNull()
  })
  it('encodes undefined/null input as undefined', () => {
    expect(toNative(undefined)).toBeUndefined()
    expect(toNative(null)).toBeUndefined()
  })
  it('encodes a valid vecAddr', () => {
    const raw = scv.vecAddr(['GBRRRRJBHQLX57QEIZQRRPEXBWM6UJC5BN4UH3WOVT3SLY7V6EQ7LR7Z'])
    expect(toNative<string[]>(raw)).toEqual(['GBRRRRJBHQLX57QEIZQRRPEXBWM6UJC5BN4UH3WOVT3SLY7V6EQ7LR7Z'])
  })
})

describe('asBigInt', () => {
  it('passes bigint through', () => {
    expect(asBigInt(42n)).toBe(42n)
  })
  it('converts number', () => {
    expect(asBigInt(7.5)).toBe(7n)
  })
  it('converts string', () => {
    expect(asBigInt('123')).toBe(123n)
  })
  it('defaults undefined to 0', () => {
    expect(asBigInt(undefined)).toBe(0n)
  })
  it('defaults null to 0', () => {
    expect(asBigInt(null)).toBe(0n)
  })
  it('defaults empty object to 0', () => {
    expect(asBigInt({})).toBe(0n)
  })
})

describe('asNumber', () => {
  it('passes number through', () => {
    expect(asNumber(3.14)).toBe(3.14)
  })
  it('converts bigint', () => {
    expect(asNumber(42n)).toBe(42)
  })
  it('converts string', () => {
    expect(asNumber('2.5')).toBe(2.5)
  })
  it('defaults undefined to 0', () => {
    expect(asNumber(undefined)).toBe(0)
  })
  it('defaults null to 0', () => {
    expect(asNumber(null)).toBe(0)
  })
})

describe('asBool', () => {
  it('returns true for true', () => {
    expect(asBool(true)).toBe(true)
  })
  it('returns false for everything else', () => {
    expect(asBool(false)).toBe(false)
    expect(asBool(1)).toBe(false)
    expect(asBool('true')).toBe(false)
    expect(asBool({})).toBe(false)
    expect(asBool(undefined)).toBe(false)
    expect(asBool(null)).toBe(false)
  })
})

describe('asStringArray', () => {
  it('passes string array through', () => {
    expect(asStringArray(['a', 'b'])).toEqual(['a', 'b'])
  })
  it('coerces number to string', () => {
    expect(asStringArray(['a', 1])).toEqual(['a', '1'])
  })
  it('returns empty for undefined', () => {
    expect(asStringArray(undefined)).toEqual([])
  })
  it('returns empty for string (not array)', () => {
    expect(asStringArray('x')).toEqual([])
  })
  it('returns empty for object', () => {
    expect(asStringArray({})).toEqual([])
  })
})

describe('camel', () => {
  it('camelCases snake_case keys', () => {
    const result = camel({ per_tx_cap: 1n, allow_all_merchants: true, label: 'x' })
    expect(result).toEqual({ perTxCap: 1n, allowAllMerchants: true, label: 'x' })
  })
  it('ignores keys without underscore', () => {
    const result = camel({ perTxCap: 1n })
    expect(result).toEqual({ perTxCap: 1n })
  })
  it('does NOT normalize nested values (top-level only)', () => {
    const result = camel({ items: [{ per_tx_cap: 1n }] })
    // camel only top-level; nested per_tx_cap stays as-is
    expect(result).toEqual({ items: [{ per_tx_cap: 1n }] })
  })
})