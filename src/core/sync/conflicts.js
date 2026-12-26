import { runTransaction } from "../database/idb.js";
import {
  getLearniumDatabase,
  isStorageStale,
} from "../database/learnium-db.js";
import { SYNC_CONFLICTS_STORE } from "../database/schema.js";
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

export async function listConflicts() {
  const db = requireStorage();
  return runTransaction(db, SYNC_CONFLICTS_STORE, "readonly", (ctx, helpers) => {
    helpers.request(ctx.store(SYNC_CONFLICTS_STORE).getAll(), (rows) => {
      helpers.succeed(rows);
    });
  });
}

export async function listOpenConflicts() {
  const rows = await listConflicts();
  return rows.filter((row) => row.status === "open");
}

export async function getConflict(conflictId) {
  const db = requireStorage();
  return runTransaction(db, SYNC_CONFLICTS_STORE, "readonly", (ctx, helpers) => {
    helpers.request(ctx.store(SYNC_CONFLICTS_STORE).get(conflictId), (row) => {
      helpers.succeed(row || null);
    });
  });
}

export async function recordConflict(conflict) {
  return enqueueWrite(async () => {
    const db = requireStorage();
    const stored = {
      conflictId: conflict.conflictId || crypto.randomUUID(),
      status: "open",
      entityType: conflict.entityType,
      entityId: conflict.entityId,
      challengeId: conflict.challengeId ?? null,
      localRevision: conflict.localRevision ?? null,
      remoteRevision: conflict.remoteRevision ?? null,
      localDeviceId: conflict.localDeviceId ?? null,
      remoteDeviceId: conflict.remoteDeviceId ?? null,
      localPayload: conflict.localPayload ?? null,
      remotePayload: conflict.remotePayload ?? null,
      localTombstone: conflict.localTombstone ?? null,
      remoteTombstone: conflict.remoteTombstone ?? null,
      remoteFileId: conflict.remoteFileId ?? null,
      createdAt: conflict.createdAt || new Date().toISOString(),
      resolvedAt: null,
      resolution: null,
    };
    return runTransaction(db, SYNC_CONFLICTS_STORE, "readwrite", (ctx, helpers) => {
      helpers.request(ctx.store(SYNC_CONFLICTS_STORE).put(stored), () => {
        helpers.succeed(stored);
      });
    });
  });
}
