import { Buffer } from 'buffer';

// stellar-sdk expects a Node-style Buffer in the browser.
if (!(globalThis as unknown as { Buffer?: unknown }).Buffer) {
  (globalThis as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;
}
