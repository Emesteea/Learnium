import { openLearniumDatabase } from "../core/database/learnium-db.js";

/**
 * Opens learnium-local before the shell mounts. A storage failure is reported
 * to Core startup and does not invent a second database or block the rest of
 * Learnium from loading.
 */
export async function runStartupGate() {
  try {
    await openLearniumDatabase();
    return {
      ready: true,
      storage: {
        available: true,
        error: null,
      },
    };
  } catch (error) {
    const message =
      error instanceof Error && error.message
        ? error.message
        : "Learnium could not open local storage (learnium-local).";

    return {
      ready: true,
      storage: {
        available: false,
        error: `${message} Challenge data cannot be saved or loaded. The rest of Learnium remains available.`,
      },
    };
  }
}
