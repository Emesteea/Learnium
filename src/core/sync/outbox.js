import { runTransaction } from "../database/idb.js";
import {
  getLearniumDatabase,
  isStorageStale,
} from "../database/learnium-db.js";
import { SYNC_OUTBOX_STORE } from "../database/schema.js";
import {
  STORAGE_ERROR_CODES,
  createStorageError,
} from "../database/storage-errors.js";
import { enqueueWrite } from "../database/write-queue.js";

export const RETRY_DELAYS_MS = Object.freeze([2000, 8000, 30000, 120000, 600000]);
export const MAX_RETRY_ATTEMPTS = RETRY_DELAYS_MS.length;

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

export function nextRetryAt(attemptCount, now = Date.now(), random = Math.random) {
  const index = Math.min(Math.max(attemptCount, 1), RETRY_DELAYS_MS.length) - 1;
  const base = RETRY_DELAYS_MS[index];
  const jitter = Math.floor(base * 0.2 * random());
  return new Date(now + base + jitter).toISOString();
}

export function retryExhausted(attemptCount) {
  return Number(attemptCount || 0) >= MAX_RETRY_ATTEMPTS;
}

export async function listOutbox() {
  const db = requireStorage();
  return runTransaction(db, SYNC_OUTBOX_STORE, "readonly", (ctx, helpers) => {
    helpers.request(ctx.store(SYNC_OUTBOX_STORE).getAll(), (rows) => {
      helpers.succeed(rows);
    });
  });
}

export async function putOutboxRow(row) {
  return enqueueWrite(async () => {
    const db = requireStorage();
    const timestamp = nowIso();
    const stored = {
      attemptCount: 0,
      nextAttemptAt: timestamp,
      lastError: null,
      resumableUri: null,
      createdAt: timestamp,
      ...row,
      updatedAt: timestamp,
    };
    return runTransaction(db, SYNC_OUTBOX_STORE, "readwrite", (ctx, helpers) => {
      helpers.request(ctx.store(SYNC_OUTBOX_STORE).put(stored), () => {
        helpers.succeed(stored);
      });
    });
  });
}

export async function updateOutboxRow(opId, patch) {
  return enqueueWrite(async () => {
    const db = requireStorage();
    return runTransaction(db, SYNC_OUTBOX_STORE, "readwrite", (ctx, helpers) => {
      const store = ctx.store(SYNC_OUTBOX_STORE);
      helpers.request(store.get(opId), (existing) => {
        if (!existing) {
          helpers.succeed(null);
          return;
        }
        const stored = {
          ...existing,
          ...patch,
          updatedAt: nowIso(),
        };
        helpers.request(store.put(stored), () => helpers.succeed(stored));
      });
    });
  });
}

export async function pendingOutboxCount() {
  const rows = await listOutbox();
  return rows.filter((row) => row.status !== "done").length;
}
