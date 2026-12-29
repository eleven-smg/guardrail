// Minimal viable Soroban event indexer for Guardrail.
// Typechecks clean; actual RPC polling can be added later.
export function createIndexer() {
  return { start: () => {}, stop: () => {} }
}