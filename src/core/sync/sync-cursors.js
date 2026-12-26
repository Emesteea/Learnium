import { runTransaction } from "../database/idb.js";
import {
  getLearniumDatabase,
  isStorageStale,
} from "../database/learnium-db.js";
import { SYNC_META_STORE } from "../database/schema.js";
import {
  STORAGE_ERROR_CODES,
  createStorageError,
} from "../database/storage-errors.js";
import { enqueueWrite } from "../database/write-queue.js";

function requireStorage() {
  if (isStorageStale()) {
    throw createStorageError(
      STORAGE_ERROR_CODES.STALE_CONNECTION,
      "Learnium storage changed in another tab. Reload this page to continue.",
    );
  }
  return getLearniumDatabase();
}

function metaValue(rows, key, fallback = null) {
  const row = rows.find((entry) => entry.key === key);
  return row ? row.value : fallback;
}

export async function readSyncCursors() {
  const db = requireStorage();
  const rows = await runTransaction(db, SYNC_META_STORE, "readonly", (ctx, helpers) => {
    helpers.request(ctx.store(SYNC_META_STORE).getAll(), (result) => {
      helpers.succeed(result);
    });
  });

  return {
    deviceId: metaValue(rows, "deviceId"),
    journalSeq: metaValue(rows, "journalSeq", 0),
    uploadedJournalSeq: metaValue(rows, "uploadedJournalSeq", 0),
    datasetId: metaValue(rows, "datasetId"),
    joinedDataset: Boolean(metaValue(rows, "joinedDataset", false)),
    startPageToken: metaValue(rows, "startPageToken"),
    syncStatus: metaValue(rows, "syncStatus", "idle"),
    keepSeparate: Boolean(metaValue(rows, "keepSeparate", false)),
    lastSyncAt: metaValue(rows, "lastSyncAt"),
    lastSyncError: metaValue(rows, "lastSyncError"),
    pendingDatasetIds: metaValue(rows, "pendingDatasetIds", []),
    syncLeaseUntil: metaValue(rows, "syncLeaseUntil"),
    preservedUnknownModuleData: metaValue(rows, "preservedUnknownModuleData", []),
    remoteJournalHeads: metaValue(rows, "remoteJournalHeads", {}),
    appliedPackHashes: metaValue(rows, "appliedPackHashes", {}),
    lastSnapshotAt: metaValue(rows, "lastSnapshotAt"),
    lastSnapshotHeads: metaValue(rows, "lastSnapshotHeads", {}),
    snapshotPackCount: metaValue(rows, "snapshotPackCount", 0),
    driveSessionWanted: Boolean(metaValue(rows, "driveSessionWanted", false)),
  };
}

export async function writeSyncCursors(patch) {
  return enqueueWrite(async () => {
    const db = requireStorage();
    const timestamp = new Date().toISOString();
    return runTransaction(db, SYNC_META_STORE, "readwrite", (ctx, helpers) => {
      const store = ctx.store(SYNC_META_STORE);
      const entries = Object.entries(patch);
      const writeNext = (index) => {
        if (index >= entries.length) {
          helpers.succeed(true);
          return;
        }
        const [key, value] = entries[index];
        helpers.request(
          store.put({ key, value, updatedAt: timestamp }),
          () => writeNext(index + 1),
        );
      };
      writeNext(0);
    });
  });
}
