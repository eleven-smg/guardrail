import type { FastifyPluginAsync } from 'fastify';
import { StrKey } from '@stellar/stellar-sdk';

/** TUSD faucet cooldown: 60 seconds per address (FAUCET_COOLDOWN). */
export const FAUCET_COOLDOWN_MS = 60_000;

export interface TokenClientLike {
  prepareFaucet(to: string): Promise<{ toXDR(format: 'base64'): string }>;
}

export interface FaucetPluginOptions {
  token?: TokenClientLike;
  cooldownMs?: number;
  /** Injectable clock for tests. */
  now?: () => number;
}

export interface FaucetRequest {
  /** Destination address to mint TUSD to. */
  to: string;
}

export interface FaucetResponse {
  success: true;
  /** Base64 XDR of the prepared faucet transaction; the client signs and submits it. */
  txXdr: string;
  /** Cooldown duration applied to this address, in milliseconds. */
  cooldownMs: number;
  /** Time until the same address may request again (equal to cooldownMs). */
  remainingMs: number;
}

/**
 * Fastify plugin: registers POST /api/faucet.
 *
 * The TUSD faucet method calls `to.require_auth()`, so the server cannot sign
 * for arbitrary destinations. It returns the prepared transaction XDR for the
 * client to sign and submit, and rate-limits one request per address per
 * 60 seconds (matching TUSD FAUCET_COOLDOWN).
 */
export const faucet: FastifyPluginAsync<FaucetPluginOptions> = async (app, opts) => {
  const cooldownMs = opts.cooldownMs ?? FAUCET_COOLDOWN_MS;
  const now = opts.now ?? Date.now;
  const token = opts.token;
  const lastCalled = new Map<string, number>();

  app.post('/api/faucet', async (req, reply) => {
    const body = (req.body ?? {}) as Partial<FaucetRequest>;
    const to = body.to;

    if (!to || typeof to !== 'string') {
      return reply.code(400).send({ error: 'to address is required' });
    }

    if (!StrKey.isValidEd25519PublicKey(to)) {
      return reply.code(400).send({ error: 'Invalid address: must be a valid Stellar G public key' });
    }

    if (!token) {
      return reply.code(503).send({ error: 'Faucet token client not configured' });
    }

    const nowMs = now();
    const last = lastCalled.get(to);
    if (last !== undefined) {
      const elapsed = nowMs - last;
      if (elapsed < cooldownMs) {
        const remainingMs = cooldownMs - elapsed;
        return reply.code(429).send({
          error: `Rate limited: please try again in ${Math.ceil(remainingMs / 1000)} seconds`,
          remainingMs,
        });
      }
      lastCalled.delete(to);
    }

    try {
      const prepared = await token.prepareFaucet(to);
      const txXdr = prepared.toXDR('base64');
      lastCalled.set(to, now());
      const result: FaucetResponse = {
        success: true,
        txXdr,
        cooldownMs,
        remainingMs: cooldownMs,
      };
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown faucet error';
      req.log.error({ err: message }, 'faucet preparation failed');
      return reply.code(502).send({ error: message });
    }
  });
};
