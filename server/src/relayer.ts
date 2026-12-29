import type { FastifyPluginAsync } from 'fastify';
import {
  BASE_FEE,
  FeeBumpTransaction,
  Keypair,
  Transaction,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk';

export const TESTNET_NETWORK_PASSPHRASE = 'Test SDF Network ; September 2015';

export interface RelaySubmitResult {
  hash: string;
  status?: string;
  value?: unknown;
  ledger?: number;
}

export interface RelayerClientLike {
  submit(
    tx: Transaction | FeeBumpTransaction,
    opts?: { timeoutMs?: number },
  ): Promise<RelaySubmitResult>;
}

export interface RelayerPluginOptions {
  guardrail?: RelayerClientLike;
  /** Optional override used by tests; defaults to guardrail.submit. */
  submit?: (tx: Transaction | FeeBumpTransaction) => Promise<RelaySubmitResult>;
  networkPassphrase?: string;
  /** Optional default fee-payer seed from server env (never logged). */
  defaultFeePayerSeed?: string;
}

export interface RelayRequest {
  /** Base64 XDR of a signed inner (submission) transaction. */
  innerTxXdr: string;
  /** Optional fee-payer secret seed; if provided, wraps the inner tx in a fee-bump. */
  feePayerSeed?: string;
  /** Optional max fee in stroops (overrides BASE_FEE default). */
  maxFee?: string | number;
}

export interface RelayResponse {
  hash: string;
  /** Fee paid (or fee budget for a fee-bump) in stroops. */
  feePaid: string;
  status: string;
  /** Inner transaction hash (hex). */
  innerTxHash: string;
}

function parseMaxFee(raw: string | number | undefined): bigint | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) throw new Error('maxFee must be a non-negative integer in stroops');
  const value = BigInt(str);
  if (value <= 0n) throw new Error('maxFee must be greater than zero');
  if (value > 9_223_372_036_854_775_807n) throw new Error('maxFee is out of range');
  return value;
}

/** Read the Soroban resource fee (if any) from a transaction envelope. */
function extractResourceFee(tx: Transaction): bigint {
  try {
    const env = tx.toEnvelope() as unknown as {
      value?: { tx?: { ext?: { type?: string; value?: { resourceFee?: unknown } } } };
    };
    const ext = env.value?.tx?.ext;
    if (ext && ext.type === 'sorobanData' && ext.value && ext.value.resourceFee !== undefined) {
      return BigInt(String(ext.value.resourceFee));
    }
  } catch {
    // fall through to zero
  }
  return 0n;
}

/**
 * Stellar SDK v17 transactions are immutable. To change the fee we clone the
 * envelope XDR, update the fee field, and carry over the existing signatures.
 */
function withFee(tx: Transaction, fee: bigint, networkPassphrase: string): Transaction {
  const feeNumber = Number(fee);
  if (!Number.isSafeInteger(feeNumber) || feeNumber < 0 || feeNumber > 4_294_967_295) {
    throw new Error('maxFee is out of range for a standard transaction');
  }
  const original = tx.toEnvelope();
  const envelopeXdr = Buffer.from(original.toXDR() as Uint8Array).toString('base64');
  const clone = xdr.TransactionEnvelope.fromXDR(envelopeXdr, 'base64');
  if (clone.type === 'envelopeTypeTxV0' || clone.type === 'envelopeTypeTx') {
    (clone.value as { tx: { fee: number } }).tx.fee = feeNumber;
  } else {
    throw new Error('Unsupported transaction envelope type');
  }
  const originalValue = original.value as { signatures?: unknown };
  if (originalValue.signatures !== undefined) {
    (clone.value as { signatures?: unknown }).signatures = originalValue.signatures;
  }
  return new Transaction(clone, networkPassphrase);
}

/**
 * Fastify plugin: registers POST /api/relay.
 *
 * Accepts a signed inner transaction and submits it, either directly (after
 * applying the fee) or wrapped in a fee-bump transaction signed by the
 * configured fee payer. Submission is performed by the injected guardrail
 * client; there is no mock fallback.
 */
export const relayer: FastifyPluginAsync<RelayerPluginOptions> = async (app, opts) => {
  const networkPassphrase = opts.networkPassphrase ?? TESTNET_NETWORK_PASSPHRASE;
  const submitFn =
    opts.submit ??
    (opts.guardrail
      ? (tx: Transaction | FeeBumpTransaction) => opts.guardrail!.submit(tx, { timeoutMs: 45_000 })
      : undefined);

  app.post('/api/relay', async (req, reply) => {
    const body = (req.body ?? {}) as Partial<RelayRequest>;
    const innerTxXdr = body.innerTxXdr;
    const feePayerSeed = body.feePayerSeed ?? opts.defaultFeePayerSeed;

    if (!innerTxXdr || typeof innerTxXdr !== 'string') {
      return reply.code(400).send({ error: 'innerTxXdr is required' });
    }

    if (!submitFn) {
      return reply.code(503).send({ error: 'Relay submitter not configured' });
    }

    let fee: bigint | undefined;
    try {
      fee = parseMaxFee(body.maxFee);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : 'Invalid maxFee' });
    }

    let builtTx: Transaction | FeeBumpTransaction;
    try {
      builtTx = TransactionBuilder.fromXDR(innerTxXdr, networkPassphrase);
    } catch (err) {
      return reply.code(400).send({
        error: `Invalid innerTxXdr: ${err instanceof Error ? err.message : 'parse failed'}`,
      });
    }

    if (
      feePayerSeed !== undefined &&
      (typeof feePayerSeed !== 'string' || feePayerSeed.length === 0)
    ) {
      return reply.code(400).send({ error: 'feePayerSeed must be a non-empty string when provided' });
    }

    let feePayerKeypair: Keypair | undefined;
    if (feePayerSeed) {
      try {
        feePayerKeypair = Keypair.fromSecret(feePayerSeed);
      } catch {
        return reply.code(400).send({ error: 'Invalid feePayerSeed' });
      }
    }

    try {
      let result: RelayResponse;

      if (feePayerKeypair) {
        if (builtTx instanceof FeeBumpTransaction) {
          return reply.code(400).send({ error: 'innerTxXdr is already a fee-bump transaction' });
        }
        const innerTx = builtTx;
        const innerFee = BigInt(innerTx.fee);
        const resourceFee = extractResourceFee(innerTx);
        const innerOps = BigInt(innerTx.operations.length || 1);
        const opsPlusOne = BigInt(innerTx.operations.length + 1);
        const minInnerBase =
          innerFee > resourceFee ? (innerFee - resourceFee + innerOps - 1n) / innerOps : 0n;
        const minBase = minInnerBase > BigInt(BASE_FEE) ? minInnerBase : BigInt(BASE_FEE);

        let perOpFee: bigint;
        if (fee !== undefined) {
          if (fee < resourceFee) {
            return reply.code(400).send({
              error: 'maxFee is below the inner transaction resource fee',
            });
          }
          perOpFee = (fee - resourceFee) / opsPlusOne;
          if (perOpFee < minBase) {
            return reply.code(400).send({
              error: `maxFee ${fee} is too low for a fee-bump (minimum ${minBase * opsPlusOne + resourceFee} stroops)`,
            });
          }
        } else {
          perOpFee = minBase;
        }

        const feeBumpTx = TransactionBuilder.buildFeeBumpTransaction(
          feePayerKeypair.publicKey(),
          perOpFee.toString(),
          innerTx,
          networkPassphrase,
        );
        feeBumpTx.sign(feePayerKeypair);

        const submitted = await submitFn(feeBumpTx);
        result = {
          hash: submitted.hash,
          feePaid: String(feeBumpTx.fee),
          status: normalizeStatus(submitted.status),
          innerTxHash: Buffer.from(innerTx.hash()).toString('hex'),
        };
      } else {
        if (builtTx instanceof FeeBumpTransaction) {
          return reply.code(400).send({
            error:
              'Fee-bump transactions must be submitted without feePayerSeed wrapping; provide the inner transaction XDR',
          });
        }
        const innerTx = builtTx;
        const directFee = fee ?? BigInt(BASE_FEE);
        const repriced = withFee(innerTx, directFee, networkPassphrase);

        const submitted = await submitFn(repriced);
        result = {
          hash: submitted.hash,
          feePaid: directFee.toString(),
          status: normalizeStatus(submitted.status),
          innerTxHash: Buffer.from(repriced.hash()).toString('hex'),
        };
      }

      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown relay error';
      req.log.error({ err: message }, 'relay submission failed');
      return reply.code(502).send({ error: message });
    }
  });
};

function normalizeStatus(status: string | undefined): string {
  if (!status) return 'success';
  if (status === 'SUCCESS') return 'success';
  return String(status).toLowerCase();
}
