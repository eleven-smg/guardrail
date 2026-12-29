import { describe, it, expect } from 'vitest'
import { toStroops, fromStroops, formatMoney, formatPeriod, formatRelative, shortAddr } from '../src/amount'

describe('toStroops', () => {
  it('parses "12.5" as 125000000n', () => {
    expect(toStroops('12.5')).toBe(125000000n)
  })
  it('parses "0" as 0n', () => {
    expect(toStroops('0')).toBe(0n)
  })
  it('parses ".5" as 5000000n', () => {
    expect(toStroops('.5')).toBe(5000000n)
  })
  it('parses "12." as 120000000n', () => {
    expect(toStroops('12.')).toBe(120000000n)
  })
  it('parses "-1.25" as -12500000n', () => {
    expect(toStroops('-1.25')).toBe(-12500000n)
  })
  it('trims whitespace', () => {
    expect(toStroops(' 1.5 ')).toBe(15000000n)
  })
  it('passes number 12.5', () => {
    expect(toStroops(12.5)).toBe(125000000n)
  })
  it('throws on 8 decimals', () => {
    expect(() => toStroops('1.23456789')).toThrow('Too many decimals')
  })
  it('throws on empty string', () => {
    expect(() => toStroops('')).toThrow('Invalid amount')
  })
  it('throws on period only', () => {
    expect(() => toStroops('.')).toThrow('Invalid amount')
  })
  it('throws on dash only', () => {
    expect(() => toStroops('-')).toThrow('Invalid amount')
  })
  it('throws on non-numeric', () => {
    expect(() => toStroops('abc')).toThrow('Invalid amount')
  })
  it('throws on exponent', () => {
    expect(() => toStroops('1e5')).toThrow('Invalid amount')
  })
  it('throws on comma-separated', () => {
    expect(() => toStroops('1,000')).toThrow('Invalid amount')
  })
})

describe('fromStroops', () => {
  it('encodes 125000000n as "12.5"', () => {
    expect(fromStroops(125000000n)).toBe('12.5')
  })
  it('encodes 100000000n as "10"', () => {
    expect(fromStroops(100000000n)).toBe('10')
  })
  it('encodes 100000000n min 2 decimals as "10.00"', () => {
    expect(fromStroops(100000000n, 2)).toBe('10.00')
  })
  it('encodes 0n as "0"', () => {
    expect(fromStroops(0n)).toBe('0')
  })
  it('encodes 0n with min 2 as "0.00"', () => {
    expect(fromStroops(0n, 2)).toBe('0.00')
  })
  it('encodes 1n as "0.0000001"', () => {
    expect(fromStroops(1n)).toBe('0.0000001')
  })
  it('encodes negative as negative string', () => {
    expect(fromStroops(-125000000n)).toBe('-12.5')
  })
  it('preserves non-trailing zeros', () => {
    expect(fromStroops(123456789n, 2)).toBe('12.3456789')
  })
})

describe('formatMoney', () => {
  it('formats 125000000n as "12.50"', () => {
    expect(formatMoney(125000000n)).toBe('12.50')
  })
  it('formats with USDC symbol', () => {
    expect(formatMoney(12345000000n, 'USDC')).toBe('1,234.50 USDC')
  })
  it('formats negative as "-1,234.50"', () => {
    expect(formatMoney(-12345000000n)).toBe('-1,234.50')
  })
  it('formats zero as "0.00 USD"', () => {
    expect(formatMoney(0n, 'USD')).toBe('0.00 USD')
  })
})

describe('formatPeriod', () => {
  it('86400 → "day"', () => {
    expect(formatPeriod(86400)).toBe('day')
  })
  it('172800 → "2 days"', () => {
    expect(formatPeriod(172800)).toBe('2 days')
  })
  it('604800 → "week"', () => {
    expect(formatPeriod(604800)).toBe('week')
  })
  it('0 → "0 days"', () => {
    expect(formatPeriod(0)).toBe('0 days')
  })
  it('3600 → "1h"', () => {
    expect(formatPeriod(3600)).toBe('1h')
  })
  it('5400 → "90m"', () => {
    expect(formatPeriod(5400)).toBe('90m')
  })
  it('90 → "2m"', () => {
    expect(formatPeriod(90)).toBe('2m')
  })
  it('86401 → "1440m"', () => {
    expect(formatPeriod(86401)).toBe('1440m')
  })
})

describe('formatRelative', () => {
  const now = Math.floor(Date.now() / 1000)
  it('30s in future → "in 30s"', () => {
    expect(formatRelative(now + 30, now)).toBe('in 30s')
  })
  it('30s past → "30s ago"', () => {
    expect(formatRelative(now - 30, now)).toBe('30s ago')
  })
  it('2m in future → "in 2m"', () => {
    expect(formatRelative(now + 120, now)).toBe('in 2m')
  })
  it('5400s past → "2h ago"', () => {
    expect(formatRelative(now - 5400, now)).toBe('2h ago')
  })
  it('129600s past → "2d ago"', () => {
    expect(formatRelative(now - 129600, now)).toBe('2d ago')
  })
  it('undefined ts → "—"', () => {
    expect(formatRelative(undefined, undefined)).toBe('—')
  })
  it('0 ts → "—" because code has !ts check', () => {
    // The code checks `if (!ts) return '—'`; !0 is true in JS
    expect(formatRelative(0, now)).toBe('—')
  })
})

describe('shortAddr', () => {
  it('shortens a full address', () => {
    expect(shortAddr('GABCDEFGHIJKLMNOPQRSTUVWXYZ234567', 4)).toBe('GABCD…4567')
  })
  it('default chars=4', () => {
    expect(shortAddr('GABCDEFGHIJKLMNOPQRSTUVWXYZ234567')).toBe('GABCD…4567')
  })
  it('empty string returns empty', () => {
    expect(shortAddr('', 4)).toBe('')
  })
})