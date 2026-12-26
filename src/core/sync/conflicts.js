import { runTransaction } from "../database/idb.js";
import {
  appendJournalEntry,
  requireNotTombstoned,
} from "../database/journal.js";
import {
  getLearniumDatabase,
  isStorageStale,
} from "../database/learnium-db.js";
import {
  CHALLENGES_STORE,
  CHESS_ENTRIES_STORE,
  GL_ENTRIES_STORE,
  SYNC_CONFLICTS_STORE,
  SYNC_META_STORE,
  TOMBSTONES_STORE,
  CHANGE_JOURNAL_STORE,
} from "../database/schema.js";
import {
  STORAGE_ERROR_CODES,
  createStorageError,
} from "../database/storage-errors.js";
import { enqueueWrite } from "../database/write-queue.js";
import { notifyLocalChange } from "./sync-events.js";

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
  return rows.filter((row) => row.status === "open" || row.status === "resolving");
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
      resolvedEntityId: null,
    };
    return runTransaction(db, SYNC_CONFLICTS_STORE, "readwrite", (ctx, helpers) => {
        helpers.request(ctx.store(SYNC_CONFLICTS_STORE).put(stored), () => {
        helpers.succeed(stored);
      });
    });
  });
}

const RESOLUTION_STORES = Object.freeze([
  CHALLENGES_STORE,
  CHESS_ENTRIES_STORE,
  GL_ENTRIES_STORE,
  TOMBSTONES_STORE,
  CHANGE_JOURNAL_STORE,
  SYNC_META_STORE,
  SYNC_CONFLICTS_STORE,
]);

function storeForConflict(conflict) {
  if (conflict.entityType === "challenge") return CHALLENGES_STORE;
  if (conflict.remotePayload?.systemId === "chess" || conflict.localPayload?.systemId === "chess") {
    return CHESS_ENTRIES_STORE;
  }
  if (
    conflict.remotePayload?.systemId === "general-learning" ||
    conflict.localPayload?.systemId === "general-learning"
  ) {
    return GL_ENTRIES_STORE;
  }
  return conflict.remotePayload?.storeName || conflict.localPayload?.storeName || null;
}

function clonePayload(payload, entityId, revision) {
  const timestamp = new Date().toISOString();
  if (!payload || typeof payload !== "object") return null;
  if (payload.challengeId && !payload.recordId && payload.title != null) {
    return {
      ...payload,
      challengeId: entityId,
      revision,
      updatedAt: timestamp,
      createdAt: payload.createdAt || timestamp,
    };
  }
  return {
    ...payload,
    recordId: entityId,
    challengeId: payload.challengeId,
    revision,
    updatedAt: timestamp,
    createdAt: payload.createdAt || timestamp,
  };
}

async function persistResolutionIntent(conflict, resolution) {
  return enqueueWrite(async () => {
    const db = requireStorage();
    return runTransaction(db, SYNC_CONFLICTS_STORE, "readwrite", (ctx, helpers) => {
      helpers.request(ctx.store(SYNC_CONFLICTS_STORE).get(conflict.conflictId), (existing) => {
        if (!existing) {
          helpers.fail(createStorageError(STORAGE_ERROR_CODES.NOT_FOUND, "Conflict was not found."));
          return;
        }
        if (existing.status === "resolved") {
          helpers.succeed(existing);
          return;
        }
        const needsNewId =
          resolution === "kept-both" ||
          Boolean(existing.localTombstone) ||
          !existing.localPayload;
        const stored = {
          ...existing,
          status: "resolving",
          resolution,
          resolvedEntityId:
            existing.resolvedEntityId ||
            (resolution === "kept-local"
              ? existing.entityId
              : needsNewId && resolution !== "kept-remote"
                ? crypto.randomUUID()
                : existing.resolvedEntityId),
        };
        if (resolution === "kept-remote" && (existing.localTombstone || !existing.localPayload)) {
          stored.resolvedEntityId = existing.resolvedEntityId || crypto.randomUUID();
        }
        helpers.request(ctx.store(SYNC_CONFLICTS_STORE).put(stored), () => {
          helpers.succeed(stored);
        });
      });
    });
  });
}

export async function resolveConflict(conflictId, resolution) {
  if (!["kept-local", "kept-remote", "kept-both"].includes(resolution)) {
    throw createStorageError(
      STORAGE_ERROR_CODES.VALIDATION,
      "Choose Keep local, Keep remote, or Keep both.",
    );
  }
  const conflict = await getConflict(conflictId);
  if (!conflict) {
    throw createStorageError(STORAGE_ERROR_CODES.NOT_FOUND, "Conflict was not found.");
  }
  if (conflict.status === "resolved" && conflict.resolution === resolution) {
    return conflict;
  }

  const pending = await persistResolutionIntent(conflict, resolution);
  const db = requireStorage();
  const storeName = storeForConflict(pending);
  const stores = [
    ...new Set(
      [...RESOLUTION_STORES, storeName, ...db.objectStoreNames].filter(
        (name) => name && name !== "syncOutbox",
      ),
    ),
  ];

  const resolved = await enqueueWrite(async () =>
    runTransaction(db, stores, "readwrite", (ctx, helpers) => {
      helpers.request(ctx.store(SYNC_CONFLICTS_STORE).get(conflictId), (current) => {
        if (!current) {
          helpers.fail(createStorageError(STORAGE_ERROR_CODES.NOT_FOUND, "Conflict was not found."));
          return;
        }
        if (current.status === "resolved") {
          helpers.succeed(current);
          return;
        }

        const finish = (resolvedEntityId) => {
          const stored = {
            ...current,
            status: "resolved",
            resolution,
            resolvedAt: new Date().toISOString(),
            resolvedEntityId: resolvedEntityId || current.entityId,
            localPayload: current.localPayload,
            remotePayload: current.remotePayload,
            localTombstone: current.localTombstone,
            remoteTombstone: current.remoteTombstone,
          };
          helpers.request(ctx.store(SYNC_CONFLICTS_STORE).put(stored), () => {
            helpers.succeed(stored);
          });
        };

        if (resolution === "kept-local") {
          finish(current.entityId);
          return;
        }

        const remotePayload = current.remotePayload;
        if (!remotePayload) {
          finish(current.entityId);
          return;
        }

        helpers.request(
          ctx.store(TOMBSTONES_STORE).index("byEntity").get([current.entityType, current.entityId]),
          (tombstone) => {
            const writeCopy = (entityId, revision, operation) => {
              const liveStore = current.entityType === "challenge" ? CHALLENGES_STORE : storeName;
              if (!liveStore) {
                helpers.fail(
                  createStorageError(
                    STORAGE_ERROR_CODES.VALIDATION,
                    "The conflict store is unavailable.",
                  ),
                );
                return;
              }
              const live = clonePayload(remotePayload, entityId, revision);
              helpers.request(ctx.store(liveStore).put(live), () => {
                appendJournalEntry(
                  ctx,
                  helpers,
                  {
                    recordedAt: live.updatedAt,
                    operation,
                    entityType: current.entityType,
                    entityId,
                    challengeId: live.challengeId || entityId,
                    systemId: live.systemId,
                    storeName: liveStore,
                    revision,
                    payload: live,
                  },
                  () => finish(entityId),
                );
              });
            };

            if (resolution === "kept-both" || tombstone) {
              const newId = current.resolvedEntityId || crypto.randomUUID();
              const liveStore = current.entityType === "challenge" ? CHALLENGES_STORE : storeName;
              helpers.request(ctx.store(liveStore).get(newId), (already) => {
                if (already) {
                  finish(newId);
                  return;
                }
                requireNotTombstoned(ctx, helpers, current.entityType, newId, () => {
                  writeCopy(newId, 1, "create");
                });
              });
              return;
            }

            const liveStore = current.entityType === "challenge" ? CHALLENGES_STORE : storeName;
            helpers.request(ctx.store(liveStore).get(current.entityId), (existing) => {
              if (!existing) {
                const newId = crypto.randomUUID();
                writeCopy(newId, 1, "create");
                return;
              }
              writeCopy(current.entityId, (existing.revision || 0) + 1, "update");
            });
          },
        );
      });
    }),
  );

  notifyLocalChange();
  return resolved;
}

export async function resumeInterruptedResolutions() {
  const rows = await listConflicts();
  const pending = rows.filter((row) => row.status === "resolving" && row.resolution);
  const resumed = [];
  for (const row of pending) {
    resumed.push(await resolveConflict(row.conflictId, row.resolution));
  }
  return resumed;
}
