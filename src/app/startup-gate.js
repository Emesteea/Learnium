/**
 * Phase 1 pass-through. Later phases can add database opening,
 * module discovery, and startup synchronisation here.
 */
export async function runStartupGate() {
  return { ready: true };
}
