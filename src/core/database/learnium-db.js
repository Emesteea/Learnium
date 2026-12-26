import {
  CHALLENGE_KEY_PATH,
  CHALLENGES_STORE,
  LEARNIUM_DB_NAME,
  LEARNIUM_DB_VERSION,
  VERSION_2_STORES,
  upgradeLearniumSchema,
} from "./schema.js";
import {
  STORAGE_ERROR_CODES,
  createStorageError,
} from "./storage-errors.js";

export {
  CHALLENGE_KEY_PATH,
  CHALLENGES_STORE,
  LEARNIUM_DB_NAME,
  LEARNIUM_DB_VERSION,
};

const BLOCKED_TIMEOUT_MS = 8000;
const RELOAD_REQUIRED_MESSAGE =
  "Learnium storage changed in another tab. Reload this page to continue.";
const NEWER_VERSION_MESSAGE =
  "Learnium could not open local storage because this database is newer than this app. Reload after updating Learnium.";

let openPromise = null;
let database = null;
let lastOpenError = null;
let stale = false;
let staleReason = null;
const staleListeners = new Set();

function createOpenError(cause, message) {
  if (cause && cause.code) return cause;
  const rawDetail =
    cause && typeof cause.message === "string" && cause.message.trim()
      ? cause.message.trim()
      : "The browser rejected the IndexedDB open request.";
  const detail = /[.!?]$/.test(rawDetail) ? rawDetail : `${rawDetail}.`;
  const error = createStorageError(
    STORAGE_ERROR_CODES.UNAVAILABLE,
    message || `Learnium could not open local storage (${LEARNIUM_DB_NAME}). ${detail}`,
    { cause },
  );
  return error;
}

function notifyStale() {
  for (const listener of staleListeners) {
    try {
      listener(getStorageStatus());
    } catch {
      // UI listeners must not break storage lifecycle.
    }
  }
}

function markStale(reason) {
  if (stale) return;
  stale = true;
  staleReason = reason;
  const db = database;
  database = null;
  openPromise = null;
  lastOpenError = createStorageError(
    STORAGE_ERROR_CODES.STALE_CONNECTION,
    RELOAD_REQUIRED_MESSAGE,
  );
  if (db) {
    db.onversionchange = null;
    db.onclose = null;
    try {
      db.close();
    } catch {
      // Closing a stale handle is best-effort.
    }
  }
  notifyStale();
}

function assertStoresPresent(db) {
  for (const storeName of VERSION_2_STORES) {
    if (!db.objectStoreNames.contains(storeName)) {
      db.close();
      throw createOpenError(
        new Error(`The ${storeName} store is missing after open.`),
      );
    }
  }
}

function attachConnectionHandlers(db) {
  db.onversionchange = () => {
    markStale("versionchange");
  };
  db.onclose = () => {
    if (database === db) {
      markStale("close");
    }
  };
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(createOpenError(new Error("IndexedDB is not available in this browser.")));
      return;
    }

    let request;
    let settled = false;
    let blockedTimer = null;

    const settle = (callback, value) => {
      if (settled) return;
      settled = true;
      if (blockedTimer) {
        clearTimeout(blockedTimer);
        blockedTimer = null;
      }
      callback(value);
    };

    try {
      request = globalThis.indexedDB.open(LEARNIUM_DB_NAME, LEARNIUM_DB_VERSION);
    } catch (cause) {
      settle(reject, createOpenError(cause));
      return;
    }

    request.onupgradeneeded = (event) => {
      upgradeLearniumSchema(request.result, request.transaction, event.oldVersion);
    };

    request.onblocked = () => {
      if (blockedTimer || settled) return;
      blockedTimer = setTimeout(() => {
        settle(
          reject,
          createOpenError(
            new Error("Opening is blocked by another Learnium tab. Close other tabs and reload."),
          ),
        );
      }, BLOCKED_TIMEOUT_MS);
    };

    request.onerror = () => {
      const cause = request.error;
      if (cause && cause.name === "VersionError") {
        settle(reject, createOpenError(cause, NEWER_VERSION_MESSAGE));
        return;
      }
      settle(reject, createOpenError(cause));
    };

    request.onsuccess = () => {
      const db = request.result;

      if (settled) {
        db.close();
        return;
      }

      if (db.version > LEARNIUM_DB_VERSION) {
        db.close();
        settle(reject, createOpenError(new Error(NEWER_VERSION_MESSAGE), NEWER_VERSION_MESSAGE));
        return;
      }

      try {
        assertStoresPresent(db);
      } catch (error) {
        settle(reject, error);
        return;
      }

      attachConnectionHandlers(db);
      settle(resolve, db);
    };
  });
}

export function getStorageStatus() {
  return {
    available: Boolean(database) && !stale,
    databaseName: LEARNIUM_DB_NAME,
    version: database ? database.version : null,
    stale,
    staleReason,
    reloadRequired: stale,
    error: lastOpenError,
  };
}

export function isStorageStale() {
  return stale;
}

export function subscribeStorageStatus(listener) {
  if (typeof listener !== "function") {
    return () => {};
  }
  staleListeners.add(listener);
  return () => staleListeners.delete(listener);
}

export function getLearniumDatabase() {
  if (stale) {
    throw createStorageError(
      STORAGE_ERROR_CODES.STALE_CONNECTION,
      RELOAD_REQUIRED_MESSAGE,
    );
  }
  if (!database) {
    throw lastOpenError || createStorageError(
      STORAGE_ERROR_CODES.UNAVAILABLE,
      "Learnium storage is not open.",
    );
  }
  return database;
}

export async function openLearniumDatabase() {
  if (stale) {
    throw createStorageError(
      STORAGE_ERROR_CODES.STALE_CONNECTION,
      RELOAD_REQUIRED_MESSAGE,
    );
  }

  if (database) return database;

  if (!openPromise) {
    openPromise = openDatabase()
      .then((db) => {
        if (stale) {
          db.close();
          throw createStorageError(
            STORAGE_ERROR_CODES.STALE_CONNECTION,
            RELOAD_REQUIRED_MESSAGE,
          );
        }
        database = db;
        lastOpenError = null;
        return db;
      })
      .catch((error) => {
        database = null;
        openPromise = null;
        lastOpenError = error instanceof Error ? error : createOpenError(error);
        throw lastOpenError;
      });
  }

  return openPromise;
}

export function closeLearniumDatabase() {
  const db = database;
  database = null;
  openPromise = null;
  if (db) {
    db.onversionchange = null;
    db.onclose = null;
    try {
      db.close();
    } catch {
      // Ignore close failures during test cleanup.
    }
  }
}
