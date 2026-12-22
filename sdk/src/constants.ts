/**
 * Network + contract constants. Defaults come from `deployments/testnet.json`
 * at build time; everything can be overridden with VITE_* env vars.
 */
export const TESTNET = {
  rpcUrl: 'https://soroban-testnet.stellar.org',
  horizonUrl: 'https://horizon-testnet.stellar.org',
  networkPassphrase: 'Test SDF Network ; September 2015',
  friendbotUrl: 'https://friendbot.stellar.org',
  explorerBase: 'https://stellar.expert/explorer/testnet',
} as const;

export const STROOPS_PER_UNIT = 10_000_000n; // 7 decimals, like USDC
export const DECIMALS = 7;

/** Seconds. */
export const PERIOD = {
  HOUR: 3_600,
  DAY: 86_400,
  WEEK: 7 * 86_400,
  MONTH: 30 * 86_400,
  YEAR: 365 * 86_400,
} as const;

export function explorerTx(hash: string): string {
  return `${TESTNET.explorerBase}/tx/${hash}`;
}

export function explorerContract(id: string): string {
  return `${TESTNET.explorerBase}/contract/${id}`;
}

export function explorerAccount(id: string): string {
  return `${TESTNET.explorerBase}/account/${id}`;
}
