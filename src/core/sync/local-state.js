import { runTransaction } from "../database/idb.js";
import {
  getLearniumDatabase,
  isStorageStale,
} from "../database/learnium-db.js";
import {
  CHANGE_JOURNAL_STORE,
  CHALLENGES_STORE,
  CHESS_ENTRIES_STORE,
  GL_ENTRIES_STORE,
  MODULES_STORE,
  SETTINGS_STORE,
  TOMBSTONES_STORE,
} from "../database/schema.js";
import {
  STORAGE_ERROR_CODES,
  createStorageError,
} from "../database/storage-errors.js";

const SNAPSHOT_STORES = Object.freeze([
  CHALLENGES_STORE,
  MODULES_STORE,
  SETTINGS_STORE,
  CHANGE_JOURNAL_STORE,
  TOMBSTONES_STORE,
  CHESS_ENTRIES_STORE,
  GL_ENTRIES_STORE,
]);

function requireStorage() {
  if (isStorageStale()) {
    throw createStorageError(
      STORAGE_ERROR_CODES.STALE_CONNECTION,
      "Learnium storage changed in another tab. Reload this page to continue.",
    );
  }
  return getLearniumDatabase();
}

const SYNC_AND_PLATFORM = new Set([
  ...SNAPSHOT_STORES,
  "syncOutbox",
  "syncConflicts",
  "appliedRemote",
  "syncMeta",
]);

export async function readLocalLearningState() {
  const db = requireStorage();
  const extraStores = [...db.objectStoreNames].filter(
    (storeName) => !SYNC_AND_PLATFORM.has(storeName),
  );
  const storeNames = [...SNAPSHOT_STORES, ...extraStores];
  return runTransaction(db, storeNames, "readonly", (ctx, helpers) => {
    const snapshot = {};
    const readNext = (index) => {
      if (index >= storeNames.length) {
        helpers.succeed(snapshot);
        return;
      }
      const storeName = storeNames[index];
      helpers.request(ctx.store(storeName).getAll(), (rows) => {
        snapshot[storeName] = rows;
        readNext(index + 1);
      });
    };
    readNext(0);
  });
}

export function localHasLearningData(state) {
  return (
    (state.challenges || []).length > 0 ||
    (state.chessEntries || []).length > 0 ||
    (state.glEntries || []).length > 0 ||
    (state.tombstones || []).length > 0 ||
    (state.changeJournal || []).length > 0
  );
}

export async function readJournalAfter(seq) {
  const state = await readLocalLearningState();
  return (state.changeJournal || [])
    .filter((row) => Number(row.seq) > Number(seq || 0))
    .sort((left, right) => left.seq - right.seq);
}
