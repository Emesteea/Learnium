import { runTransaction } from "./idb.js";
import {
  getLearniumDatabase,
  isStorageStale,
} from "./learnium-db.js";
import {
  LEARNIUM_DB_VERSION,
  SYNC_META_STORE,
} from "./schema.js";
import {
  STORAGE_ERROR_CODES,
  createStorageError,
} from "./storage-errors.js";
import { enqueueWrite } from "./write-queue.js";

function requireStorage() {
  if (isStorageStale()) {
    throw createStorageError(
      STORAGE_ERROR_CODES.STALE_CONNECTION,
      "Learnium storage changed in another tab. Reload this page to continue.",
    );
  }
  return getLearniumDatabase();
}

function nowIso() {
  return new Date().toISOString();
}

function metaValue(rows, key) {
  const row = rows.find((entry) => entry.key === key);
  return row ? row.value : undefined;
}

export async function readSyncMeta() {
  const db = requireStorage();
  const rows = await runTransaction(db, SYNC_META_STORE, "readonly", (ctx, helpers) => {
    helpers.request(ctx.store(SYNC_META_STORE).getAll(), (result) => {
      helpers.succeed(result);
    });
  });

  return {
    deviceId: metaValue(rows, "deviceId") ?? null,
    databaseSchemaVersion: metaValue(rows, "databaseSchemaVersion") ?? null,
    journalSeq: metaValue(rows, "journalSeq") ?? null,
    createdAt: metaValue(rows, "createdAt") ?? null,
    rows,
  };
}

/**
 * Generates deviceId only when it is missing. Never replaces a stored id.
 * Keeps schema version and journalSeq present for Phase 4 metadata.
 */
export async function ensureSyncMeta() {
  return enqueueWrite(async () => {
    const db = requireStorage();
    const timestamp = nowIso();

    return runTransaction(db, SYNC_META_STORE, "readwrite", (ctx, helpers) => {
      const store = ctx.store(SYNC_META_STORE);
      helpers.request(store.getAll(), (rows) => {
        const current = {
          deviceId: metaValue(rows, "deviceId"),
          databaseSchemaVersion: metaValue(rows, "databaseSchemaVersion"),
          journalSeq: metaValue(rows, "journalSeq"),
          createdAt: metaValue(rows, "createdAt"),
        };

        const writes = [];
        if (typeof current.deviceId !== "string" || !current.deviceId.trim()) {
          writes.push({
            key: "deviceId",
            value: crypto.randomUUID(),
            updatedAt: timestamp,
          });
        }
        if (!Number.isInteger(current.databaseSchemaVersion)) {
          writes.push({
            key: "databaseSchemaVersion",
            value: LEARNIUM_DB_VERSION,
            updatedAt: timestamp,
          });
        }
        if (!Number.isInteger(current.journalSeq) || current.journalSeq < 0) {
          writes.push({
            key: "journalSeq",
            value: 0,
            updatedAt: timestamp,
          });
        }
        if (typeof current.createdAt !== "string" || !current.createdAt.trim()) {
          writes.push({
            key: "createdAt",
            value: timestamp,
            updatedAt: timestamp,
          });
        }
        const extras = [
          ["uploadedJournalSeq", 0],
          ["datasetId", null],
          ["joinedDataset", false],
          ["startPageToken", null],
          ["syncStatus", "idle"],
          ["keepSeparate", false],
          ["driveSessionWanted", false],
        ];
        for (const [key, value] of extras) {
          if (!rows.some((entry) => entry.key === key)) {
            writes.push({ key, value, updatedAt: timestamp });
          }
        }

        const writeNext = (index) => {
          if (index >= writes.length) {
            helpers.request(store.getAll(), (nextRows) => {
              helpers.succeed({
                deviceId: metaValue(nextRows, "deviceId") ?? null,
                databaseSchemaVersion: metaValue(nextRows, "databaseSchemaVersion") ?? null,
                journalSeq: metaValue(nextRows, "journalSeq") ?? null,
                createdAt: metaValue(nextRows, "createdAt") ?? null,
              });
            });
            return;
          }
          helpers.request(store.put(writes[index]), () => writeNext(index + 1));
        };

        writeNext(0);
      });
    });
  });
}
