export const LEARNIUM_DB_NAME = "learnium-local";
export const LEARNIUM_DB_VERSION = 1;
export const CHALLENGES_STORE = "challenges";
export const CHALLENGE_KEY_PATH = "challengeId";

let openPromise = null;
let database = null;
let lastOpenError = null;

function createOpenError(cause) {
  const rawDetail =
    cause && typeof cause.message === "string" && cause.message.trim()
      ? cause.message.trim()
      : "The browser rejected the IndexedDB open request.";
  const detail = /[.!?]$/.test(rawDetail) ? rawDetail : `${rawDetail}.`;
  const error = new Error(
    `Learnium could not open local storage (${LEARNIUM_DB_NAME}). ${detail}`,
  );
  error.cause = cause;
  return error;
}

function ensureChallengesStore(db) {
  if (!db.objectStoreNames.contains(CHALLENGES_STORE)) {
    db.createObjectStore(CHALLENGES_STORE, { keyPath: CHALLENGE_KEY_PATH });
  }
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(createOpenError(new Error("IndexedDB is not available in this browser.")));
      return;
    }

    let request;
    let settled = false;

    const settle = (callback, value) => {
      if (settled) return;
      settled = true;
      callback(value);
    };

    try {
      request = globalThis.indexedDB.open(LEARNIUM_DB_NAME, LEARNIUM_DB_VERSION);
    } catch (cause) {
      settle(reject, createOpenError(cause));
      return;
    }

    request.onupgradeneeded = () => {
      // Create only the store Phase 2 needs. Never drop an existing store.
      ensureChallengesStore(request.result);
    };

    request.onblocked = () => {
      settle(
        reject,
        createOpenError(
          new Error("Opening is blocked by another Learnium tab. Close other tabs and reload."),
        ),
      );
    };

    request.onerror = () => {
      settle(reject, createOpenError(request.error));
    };

    request.onsuccess = () => {
      const db = request.result;

      if (settled) {
        db.close();
        return;
      }

      db.onversionchange = () => {
        db.close();
        if (database === db) {
          database = null;
          openPromise = null;
        }
      };

      if (!db.objectStoreNames.contains(CHALLENGES_STORE)) {
        db.close();
        settle(
          reject,
          createOpenError(
            new Error(`The ${CHALLENGES_STORE} store is missing after open.`),
          ),
        );
        return;
      }

      settle(resolve, db);
    };
  });
}

export function getStorageStatus() {
  return {
    available: Boolean(database),
    databaseName: LEARNIUM_DB_NAME,
    error: lastOpenError,
  };
}

export function getLearniumDatabase() {
  if (!database) {
    throw lastOpenError || new Error("Learnium storage is not open.");
  }
  return database;
}

export async function openLearniumDatabase() {
  if (database) return database;

  if (!openPromise) {
    openPromise = openDatabase()
      .then((db) => {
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
