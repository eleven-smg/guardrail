import { DECIMALS, STROOPS_PER_UNIT } from './constants';

/** "12.5" -> 125000000n (7 decimals). Throws on invalid input. */
export function toStroops(value: string | number): bigint {
  const s = typeof value === 'number' ? value.toString() : value.trim();
  if (!/^-?\d*(\.\d*)?$/.test(s) || s === '' || s === '.' || s === '-') {
    throw new Error(`Invalid amount: ${value}`);
  }
  const negative = s.startsWith('-');
  const [whole, frac = ''] = s.replace('-', '').split('.');
  if (frac.length > DECIMALS) {
    throw new Error(`Too many decimals (max ${DECIMALS})`);
  }
  const padded = frac.padEnd(DECIMALS, '0');
  const n = BigInt(whole || '0') * STROOPS_PER_UNIT + BigInt(padded || '0');
  return negative ? -n : n;
}

/** 125000000n -> "12.5" (trailing zeros trimmed, min 2 decimals for money UI). */
export function fromStroops(value: bigint, minDecimals = 0): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / STROOPS_PER_UNIT;
  const frac = (abs % STROOPS_PER_UNIT).toString().padStart(DECIMALS, '0');
  let trimmed = frac.replace(/0+$/, '');
  if (trimmed.length < minDecimals) trimmed = trimmed.padEnd(minDecimals, '0');
  const sign = negative ? '-' : '';
  return trimmed.length > 0 ? `${sign}${whole}.${trimmed}` : `${sign}${whole}`;
}

/** Money formatting: always 2 decimals, thousands separators. */
export function formatMoney(value: bigint, symbol = ''): string {
  const raw = fromStroops(value, 2);
  const [w, f] = raw.split('.');
  const withSep = w.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${withSep}.${f ?? '00'}${symbol ? ` ${symbol}` : ''}`;
}

export function formatPeriod(seconds: number): string {
  if (seconds % 86_400 === 0) {
    const days = seconds / 86_400;
    if (days === 1) return 'day';
    if (days === 7) return 'week';
    if (days === 30) return 'month';
    if (days === 365) return 'year';
    return `${days} days`;
  }
  if (seconds % 3_600 === 0) return `${seconds / 3_600}h`;
  return `${Math.round(seconds / 60)}m`;
}

export function formatTime(ts: number): string {
  if (!ts) return '—';
  return new Date(ts * 1000).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDate(ts: number): string {
  if (!ts) return '—';
  return new Date(ts * 1000).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatRelative(ts: number, now = Math.floor(Date.now() / 1000)): string {
  if (!ts) return '—';
  const diff = ts - now;
  const abs = Math.abs(diff);
  let value: string;
  if (abs < 90) value = `${abs}s`;
  else if (abs < 5_400) value = `${Math.round(abs / 60)}m`;
  else if (abs < 129_600) value = `${Math.round(abs / 3_600)}h`;
  else value = `${Math.round(abs / 86_400)}d`;
  return diff >= 0 ? `in ${value}` : `${value} ago`;
}

export function shortAddr(addr: string, chars = 4): string {
  if (!addr) return '';
  return `${addr.slice(0, chars + 1)}…${addr.slice(-chars)}`;
}
