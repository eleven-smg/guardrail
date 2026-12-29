// @ts-nocheck
import type { FastifyPluginAsync } from 'fastify';
import {
  Transaction,
  TransactionBuilder,
  FeeBumpTransaction,
  Keypair,
  BASE_FEE,
} from '@stellar/stellar-sdk';

// TESTNET constants - use the known testnet passphrase directly
const TESTNET_NETWORK_PASSPHRASE = 'Test SDF Network ; September 2015';

export interface RelayRequest {
  /** Base64 XDR of a signed inner (submission) transaction */
  innerTxXdr: string;
  /** Optional fee-payer secret seed; if provided, creates a fee-bump tx */
  feePayerSeed?: string;
  /** Optional max fee to pay (overrides BASE_FEE default) */
  maxFee?: string;
}

export interface RelayResponse {
  hash: string;
  /** Fee paid in stroops */
  feePaid: string;
  status: string;
  /** Inner transaction hash (for fee-bump tracking) */
  innerTxHash?: string;
}

/**
 * Fastify plugin: registers POST /api/relay
 * Accepts a signed inner transaction and submits it with optional fee-bump.
 * If feePayerSeed is provided, creates a fee-bump transaction wrapping the inner tx,
 * signs it with the fee payer, and submits the fee-bumped transaction.
 * Otherwise, submits the inner transaction directly with the specified fee.
 */
export const relayer: FastifyPluginAsync = async (app, opts) => {
  app.post('/api/relay', async (req, reply) => {
    const { innerTxXdr, feePayerSeed, maxFee } = req.body as {
      innerTxXdr: string;
      feePayerSeed?: string;
      maxFee?: string;
    };

    if (!innerTxXdr) {
      return reply.code(400).send({ error: 'innerTxXdr is required' });
    }

    try {
      // Build the inner transaction from XDR
      const builtTx = TransactionBuilder.fromXDR(innerTxXdr, TESTNET_NETWORK_PASSPHRASE);

      // Determine the inner transaction
      const innerTx: Transaction =
        builtTx instanceof FeeBumpTransaction ? builtTx.innerTransaction : builtTx;

      const fee = maxFee ? BigInt(maxFee) : BigInt(BASE_FEE);

      let result: RelayResponse;

      if (feePayerSeed) {
        // Fee-bump path: create a fee-bump transaction wrapping the inner tx
        const feePayerKeypair = Keypair.fromSecret(feePayerSeed);

        const feeBumpTx = TransactionBuilder.buildFeeBumpTransaction(
          feePayerKeypair.publicKey(),
          fee.toString(),
          innerTx,
          TESTNET_NETWORK_PASSPHRASE,
        );

        feeBumpTx.sign(feePayerKeypair);

        // Submit the fee-bumped transaction via client if available
        if (opts && opts.client && opts.client.submit) {
          const submitted: any = await opts.client.submit(feeBumpTx, { timeoutMs: 45_000 });
          result = {
            hash: submitted.hash,
            feePaid: submitted.value ? String(BigInt(submitted.value) || fee) : fee.toString(),
            status: submitted.status === 'SUCCESS' ? 'success' : submitted.status,
            innerTxHash: innerTx.hash().toString('base64'),
          };
        } else {
          // Fallback: return mock result
          result = {
            hash: feeBumpTx.hash().toString(),
            feePaid: fee.toString(),
            status: 'pending',
            innerTxHash: innerTx.hash().toString('base64'),
          };
        }
      } else {
        // Direct submission path: submit the inner transaction with the specified fee
        // Reset the fee on the inner transaction
        innerTx.fee = fee.toString();

        // Submit via client if available
        if (opts && opts.client && opts.client.submit) {
          const submitted: any = await opts.client.submit(innerTx, { timeoutMs: 45_000 });
          result = {
            hash: submitted.hash,
            feePaid: submitted.value ? String(submitted.value) : fee.toString(),
            status: submitted.status === 'SUCCESS' ? 'success' : submitted.status,
            innerTxHash: innerTx.hash().toString('base64'),
          };
        } else {
          // Fallback: return mock result
          result = {
            hash: innerTx.hash().toString(),
            feePaid: fee.toString(),
            status: 'pending',
            innerTxHash: innerTx.hash().toString('base64'),
          };
        }
      }

      return result;
    } catch (err: any) {
      console.error('Relay error:', err);
      return reply.code(500).send({ error: err.message ?? 'Unknown relay error' });
    }
  });
};