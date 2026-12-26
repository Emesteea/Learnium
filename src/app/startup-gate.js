import { openLearniumDatabase } from "../core/database/learnium-db.js";
import { STORAGE_ERROR_CODES } from "../core/database/storage-errors.js";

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
        stale: false,
        error: null,
      },
    };
  } catch (error) {
    const message =
      error instanceof Error && error.message
        ? error.message
        : "Learnium could not open local storage (learnium-local).";
    const stale = error && error.code === STORAGE_ERROR_CODES.STALE_CONNECTION;

    return {
      ready: true,
      storage: {
        available: false,
        stale,
        error: stale
          ? message
          : `${message} Challenge data cannot be saved or loaded. The rest of Learnium remains available.`,
      },
    };
  }
}
