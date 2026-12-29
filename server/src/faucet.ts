// @ts-nocheck
import type { FastifyPluginAsync } from 'fastify';

// TUSD faucet cooldown: 60 seconds per address (FAUCET_COOLDOWN)
const FAUCET_COOLDOWN_MS = 60_000;

// In-memory rate limit: last faucet call per address
const faucetLastCalled = new Map<string, number>();

function checkRateLimit(address: string): { allowed: boolean; remainingMs: number } {
  const last = faucetLastCalled.get(address);
  const now = Date.now();
  if (!last) {
    return { allowed: true, remainingMs: 0 };
  }
  const elapsed = now - last;
  if (elapsed < FAUCET_COOLDOWN_MS) {
    return { allowed: false, remainingMs: FAUCET_COOLDOWN_MS - elapsed };
  }
  // Cooldown expired, reset
  faucetLastCalled.delete(address);
  return { allowed: true, remainingMs: 0 };
}

export interface FaucetRequest {
  /** Destination address to mint USDC (TUSD) to */
  to: string;
}

export interface FaucetResponse {
  success: boolean;
  /** Transaction hash, if successful */
  txHash?: string;
  /** Remaining cooldown in milliseconds (0 if not rate-limited) */
  remainingCooldown?: number;
  /** Error message, if any */
  error?: string;
  /** XDR of prepared transaction for client-side signing */
  txXdr?: string;
}

/**
 * Fastify plugin: registers POST /api/faucet
 * Mints demo USDC (TUSD) to the given address via the TUSD faucet contract method.
 * Rate-limited to one drip per 60 seconds per address (matching TUSD FAUCET_COOLDOWN).
 */
export const faucet: FastifyPluginAsync = async (app, opts) => {
  app.post('/api/faucet', async (req, reply) => {
    const { to } = req.body as { to: string };

    if (!to) {
      return reply.code(400).send({ error: 'to address is required' });
    }

    // Validate address format (basic check)
    if (!to.startsWith('G')) {
      return reply.code(400).send({ error: 'Invalid address format: must start with G (public key)' });
    }

    // Check rate limit
    const { allowed, remainingMs } = checkRateLimit(to);
    if (!allowed) {
      return {
        success: false,
        remainingCooldown: remainingMs,
        error: `Rate limited: please try again in ${Math.ceil(remainingMs / 1000)} seconds`,
      };
    }

    // Record this call
    faucetLastCalled.set(to, Date.now());

    try {
      const client = opts && opts.client;

      let txXdr: string | undefined;

      if (client && client.prepare) {
        // Prepare the faucet transaction
        try {
          const prepared: any = await client.prepare('faucet', [to], to);
          txXdr = prepared.toXDR('base64');
        } catch (e) {
          // Fallback
          const prepared: any = await client.prepare('faucet', [to], to);
          txXdr = prepared.toXDR('base64');
        }
      } else {
        return reply.code(500).send({ error: 'Guardrail client not available' });
      }

      return {
        success: true,
        txXdr,
        remainingCooldown: 0,
      };
    } catch (err: any) {
      console.error('Faucet error:', err);
      // Reset rate limit on error so user can retry
      faucetLastCalled.delete(to);
      return reply.code(500).send({ error: err.message ?? 'Unknown faucet error' });
    }
  });
};