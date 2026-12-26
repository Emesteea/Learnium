import { runTransaction } from "./idb.js";
import {
  getLearniumDatabase,
  isStorageStale,
} from "./learnium-db.js";
import {
  CURRENT_STORES,
  LEARNIUM_DB_NAME,
  LEARNIUM_DB_VERSION,
} from "./schema.js";
import {
  STORAGE_ERROR_CODES,
  createStorageError,
} from "./storage-errors.js";

function requireStorage() {
  if (isStorageStale()) {
    throw createStorageError(
      STORAGE_ERROR_CODES.STALE_CONNECTION,
      "Learnium storage changed in another tab. Reload this page to continue.",
    );
  }
  return getLearniumDatabase();
}

function metaValue(rows, key) {
  const row = (rows || []).find((entry) => entry.key === key);
  return row ? row.value : null;
}

export function exportFilename(timestamp = new Date()) {
  const stamp = timestamp.toISOString().replace(/[:.]/g, "-");
  return `learnium-local-export-${stamp}.json`;
}

/**
 * Reads every required store in one readonly transaction so the snapshot is
 * consistent. Empty databases still produce a valid export object.
 */
export async function buildLearniumExport() {
  const db = requireStorage();
  const storeNames = [...db.objectStoreNames];
  const requiredMissing = CURRENT_STORES.filter(
    (storeName) => !storeNames.includes(storeName),
  );
  if (requiredMissing.length > 0) {
    throw createStorageError(
      STORAGE_ERROR_CODES.TRANSACTION,
      `Learnium could not export because ${requiredMissing.join(", ")} is missing.`,
    );
  }

  const stores = await runTransaction(db, storeNames, "readonly", (ctx, helpers) => {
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

  const exportedAt = new Date().toISOString();
  const payload = {
    format: "learnium-local-export",
    exportedAt,
    databaseName: LEARNIUM_DB_NAME,
    databaseVersion: db.version || LEARNIUM_DB_VERSION,
    schema: {
      databaseSchemaVersion: metaValue(stores.syncMeta, "databaseSchemaVersion"),
      deviceId: metaValue(stores.syncMeta, "deviceId"),
      journalSeq: metaValue(stores.syncMeta, "journalSeq"),
      createdAt: metaValue(stores.syncMeta, "createdAt"),
    },
    stores,
    relationships: (stores.challenges || []).map((challenge) => ({
      challengeId: challenge.challengeId,
      systemId: challenge.systemId,
    })),
  };

  return {
    filename: exportFilename(new Date(exportedAt)),
    payload,
    json: `${JSON.stringify(payload, null, 2)}\n`,
  };
}

export async function downloadLearniumExport() {
  const exported = await buildLearniumExport();
  if (typeof document === "undefined") {
    return exported;
  }

  const blob = new Blob([exported.json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = exported.filename;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return exported;
}
