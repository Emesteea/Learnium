import { runTransaction } from "../database/idb.js";
import {
  getLearniumDatabase,
  isStorageStale,
} from "../database/learnium-db.js";
import { APPLIED_REMOTE_STORE } from "../database/schema.js";
import {
  STORAGE_ERROR_CODES,
  createStorageError,
} from "../database/storage-errors.js";

function requireStorage() {
  if (isStorageStale()) {
    throw createStorageError(
      STORAGE_ERROR_CODES.STALE_CONNECTION,
      "Learnium storage changed in another tab. Reload this page to continue.",
    );
  }
  return getLearniumDatabase();
}

export function appliedRemoteId(deviceId, journalId) {
  return `${deviceId}:${journalId}`;
}

export async function hasAppliedRemote(deviceId, journalId) {
  const db = requireStorage();
  return runTransaction(db, APPLIED_REMOTE_STORE, "readonly", (ctx, helpers) => {
    helpers.request(
      ctx.store(APPLIED_REMOTE_STORE).get(appliedRemoteId(deviceId, journalId)),
      (row) => helpers.succeed(Boolean(row)),
    );
  });
}

export function writeAppliedRemote(ctx, helpers, { deviceId, journalId, fileId }, onDone) {
  helpers.request(
    ctx.store(APPLIED_REMOTE_STORE).put({
      appliedId: appliedRemoteId(deviceId, journalId),
      deviceId,
      journalId,
      fileId: fileId || null,
      appliedAt: new Date().toISOString(),
    }),
    () => onDone(),
  );
}
