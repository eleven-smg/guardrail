import deployments from '../deployments.json';
import { TESTNET } from '@guardrail/sdk';

type Deployments = typeof deployments;

const env = import.meta.env as Record<string, string | undefined>;

export const config = {
  network: deployments.network ?? 'testnet',
  networkPassphrase: env.VITE_NETWORK_PASSPHRASE ?? deployments.networkPassphrase ?? TESTNET.networkPassphrase,
  rpcUrl: env.VITE_RPC_URL ?? deployments.rpcUrl ?? TESTNET.rpcUrl,
  horizonUrl: deployments.horizonUrl ?? TESTNET.horizonUrl,
  explorer: deployments.explorer ?? TESTNET.explorerBase,
  contractId: env.VITE_CONTRACT_ID ?? (deployments as Deployments).contracts.guardrail.id ?? '',
  tokenId: env.VITE_TOKEN_ID ?? (deployments as Deployments).contracts.dusdc.id ?? '',
  admin: (deployments as Deployments).actors?.admin ?? '',
  deployedAt: (deployments as Deployments).deployedAt ?? '',
  faucetAmount: BigInt((deployments as Deployments).contracts.dusdc.faucetAmount ?? '100000000000'),
  apiUrl: env.VITE_API_URL ?? '',
  isConfigured: Boolean(
    (env.VITE_CONTRACT_ID ?? (deployments as Deployments).contracts.guardrail.id) &&
      (env.VITE_TOKEN_ID ?? (deployments as Deployments).contracts.dusdc.id),
  ),
  explorerTx: (hash: string) => `${env.VITE_EXPLORER ?? deployments.explorer ?? TESTNET.explorerBase}/tx/${hash}`,
  explorerContract: (id: string) => `${env.VITE_EXPLORER ?? deployments.explorer ?? TESTNET.explorerBase}/contract/${id}`,
  explorerAccount: (id: string) => `${env.VITE_EXPLORER ?? deployments.explorer ?? TESTNET.explorerBase}/account/${id}`,
};
