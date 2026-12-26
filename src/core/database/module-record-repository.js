import { isPreviewerTestChallengeId } from "../modules/previewer-context.js";
import { runTransaction } from "./idb.js";
import {
  appendJournalEntry,
  requireNotTombstoned,
  writeModuleRecordTombstone,
} from "./journal.js";
import {
  getLearniumDatabase,
  isStorageStale,
} from "./learnium-db.js";
import {
  CHALLENGES_STORE,
  compatibilityKindForSystemId,
  moduleWriteStores,
  storeNameForSystemId,
} from "./schema.js";
import {
  STORAGE_ERROR_CODES,
  createStorageError,
} from "./storage-errors.js";
import { enqueueWrite } from "./write-queue.js";
import { notifyLocalChange } from "../sync/sync-events.js";

const DEFAULT_LIST_LIMIT = 50;
const MAX_LIST_LIMIT = 200;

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

function clone(value) {
  return value == null ? value : structuredClone(value);
}

function requireId(value, label) {
  const id = String(value ?? "").trim();
  if (!id) {
    throw createStorageError(
      STORAGE_ERROR_CODES.VALIDATION,
      `${label} is required.`,
    );
  }
  return id;
}

function requireStoreName(systemId) {
  const storeName = storeNameForSystemId(systemId);
  if (!storeName) {
    throw createStorageError(
      STORAGE_ERROR_CODES.FORBIDDEN,
      "This module has no approved persistent store.",
      { systemId },
    );
  }
  return storeName;
}

function requireMountedChallenge(mountedChallengeId, challengeId) {
  const mounted = requireId(mountedChallengeId, "mounted challengeId");
  const requested = requireId(challengeId, "challengeId");
  if (requested !== mounted) {
    throw createStorageError(
      STORAGE_ERROR_CODES.FORBIDDEN,
      "This storage adapter can only access the mounted challenge.",
      { mountedChallengeId: mounted, challengeId: requested },
    );
  }
  return requested;
}

function rejectPreviewerId(challengeId) {
  if (isPreviewerTestChallengeId(challengeId)) {
    throw createStorageError(
      STORAGE_ERROR_CODES.FORBIDDEN,
      "Previewer records cannot be written to production storage.",
      { challengeId },
    );
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function compatibilityDocument(record) {
  if (!record) return undefined;
  return clone({
    ...record.data,
    challengeId: record.challengeId,
    kind: record.kind,
    revision: record.revision,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  });
}

function isCompatibilityRecord(record) {
  return Boolean(record) && record.recordId === record.challengeId;
}

function extractCompatibilityData(record, challengeId, systemId) {
  const data = { ...record };
  delete data.challengeId;
  delete data.recordId;
  delete data.systemId;
  delete data.revision;
  delete data.createdAt;
  delete data.updatedAt;
  const kind =
    typeof record.kind === "string" && record.kind.trim()
      ? record.kind.trim()
      : compatibilityKindForSystemId(systemId);
  delete data.kind;
  return { kind, data: { ...data, notes: data.notes } };
}

function rejectTombstonedWrite(ctx, helpers, challengeId, recordId, onClear) {
  requireNotTombstoned(ctx, helpers, "challenge", challengeId, () => {
    requireNotTombstoned(ctx, helpers, "module-record", recordId, onClear);
  });
}

function readLiveChallenge(ctx, helpers, challengeId, systemId, onFound) {
  helpers.request(ctx.store(CHALLENGES_STORE).get(challengeId), (challenge) => {
    if (!challenge) {
      helpers.fail(
        createStorageError(
          STORAGE_ERROR_CODES.FORBIDDEN,
          "The challenge is missing or deleted.",
          { challengeId, systemId },
        ),
      );
      return;
    }
    if (challenge.systemId !== systemId) {
      helpers.fail(
        createStorageError(
          STORAGE_ERROR_CODES.FORBIDDEN,
          "This challenge belongs to another module.",
          { challengeId, systemId, assignedSystemId: challenge.systemId },
        ),
      );
      return;
    }
    onFound(challenge);
  });
}

function requireRevisionMatch(existing, expectedRevision, recordId) {
  if (expectedRevision === undefined || expectedRevision === null) {
    return;
  }
  if (existing.revision !== expectedRevision) {
    throw createStorageError(
      STORAGE_ERROR_CODES.CONFLICT,
      "This record changed in another tab. Reload and try again.",
      {
        recordId,
        expectedRevision,
        actualRevision: existing.revision,
      },
    );
  }
}

export function createPersistentModuleStorage({ systemId, challengeId }) {
  const boundSystemId = requireId(systemId, "systemId");
  const mountedChallengeId = requireId(challengeId, "challengeId");
  const storeName = requireStoreName(boundSystemId);
  const writeStores = moduleWriteStores(storeName);

  async function readRecord(recordId) {
    const id = requireId(recordId, "recordId");
    const db = requireStorage();
    return runTransaction(db, storeName, "readonly", (ctx, helpers) => {
      helpers.request(ctx.store(storeName).get(id), (row) => {
        helpers.succeed(row || null);
      });
    });
  }

  return {
    async get(challengeId) {
      const id = requireMountedChallenge(mountedChallengeId, challengeId);
      rejectPreviewerId(id);
      const record = await readRecord(id);
      if (!record || record.systemId !== boundSystemId || !isCompatibilityRecord(record)) {
        return undefined;
      }
      return compatibilityDocument(record);
    },

    async put(record) {
      if (!isPlainObject(record)) {
        throw createStorageError(
          STORAGE_ERROR_CODES.VALIDATION,
          "put requires a record object.",
        );
      }
      const id = requireMountedChallenge(mountedChallengeId, record.challengeId);
      rejectPreviewerId(id);
      const { kind, data } = extractCompatibilityData(record, id, boundSystemId);
      const expectedRevision = record.revision;

      const stored = await enqueueWrite(async () => {
        const db = requireStorage();
        const timestamp = nowIso();
        return runTransaction(db, writeStores, "readwrite", (ctx, helpers) => {
          rejectTombstonedWrite(ctx, helpers, id, id, () => {
            readLiveChallenge(ctx, helpers, id, boundSystemId, () => {
              helpers.request(ctx.store(storeName).get(id), (existing) => {
                try {
                  if (existing) {
                    requireRevisionMatch(existing, expectedRevision, id);
                  }
                } catch (error) {
                  helpers.fail(error);
                  return;
                }

                const stored = {
                  recordId: id,
                  challengeId: id,
                  systemId: boundSystemId,
                  kind,
                  data,
                  revision: existing ? existing.revision + 1 : 1,
                  createdAt: existing ? existing.createdAt : timestamp,
                  updatedAt: timestamp,
                };

                helpers.request(ctx.store(storeName).put(stored), () => {
                  appendJournalEntry(
                    ctx,
                    helpers,
                    {
                      recordedAt: timestamp,
                      operation: existing ? "update" : "create",
                      entityType: "module-record",
                      entityId: stored.recordId,
                      challengeId: stored.challengeId,
                      systemId: stored.systemId,
                      storeName,
                      revision: stored.revision,
                      payload: clone(stored),
                    },
                    () => helpers.succeed(compatibilityDocument(stored)),
                  );
                });
              });
            });
          });
        });
      });
      notifyLocalChange();
      return stored;
    },

    async delete(challengeId) {
      const id = requireMountedChallenge(mountedChallengeId, challengeId);
      rejectPreviewerId(id);

      const deleted = await enqueueWrite(async () => {
        const db = requireStorage();
        const timestamp = nowIso();
        return runTransaction(db, writeStores, "readwrite", (ctx, helpers) => {
          rejectTombstonedWrite(ctx, helpers, id, id, () => {
            readLiveChallenge(ctx, helpers, id, boundSystemId, () => {
              helpers.request(ctx.store(storeName).get(id), (existing) => {
                if (!existing) {
                  helpers.succeed(undefined);
                  return;
                }
                helpers.request(ctx.store(storeName).delete(id), () => {
                  writeModuleRecordTombstone(ctx, helpers, existing, timestamp, () => {
                    appendJournalEntry(
                      ctx,
                      helpers,
                      {
                        recordedAt: timestamp,
                        operation: "delete",
                        entityType: "module-record",
                        entityId: existing.recordId,
                        challengeId: existing.challengeId,
                        systemId: existing.systemId,
                        storeName,
                        revision: existing.revision,
                        payload: {
                          recordId: existing.recordId,
                          challengeId: existing.challengeId,
                          systemId: existing.systemId,
                          revision: existing.revision,
                        },
                      },
                      () => helpers.succeed(undefined),
                    );
                  });
                });
              });
            });
          });
        });
      });
      notifyLocalChange();
      return deleted;
    },

    async list() {
      const db = requireStorage();
      const rows = await runTransaction(db, storeName, "readonly", (ctx, helpers) => {
        helpers.request(ctx.store(storeName).getAll(), (records) => {
          helpers.succeed(records);
        });
      });
      return rows
        .filter((record) => record.systemId === boundSystemId && isCompatibilityRecord(record))
        .map((record) => compatibilityDocument(record));
    },

    async getRecord(recordId) {
      const id = requireId(recordId, "recordId");
      const record = await readRecord(id);
      if (!record) return undefined;
      if (record.systemId !== boundSystemId) {
        throw createStorageError(
          STORAGE_ERROR_CODES.FORBIDDEN,
          "This record belongs to another module.",
          { recordId: id, systemId: boundSystemId },
        );
      }
      if (record.challengeId !== mountedChallengeId) {
        throw createStorageError(
          STORAGE_ERROR_CODES.FORBIDDEN,
          "This storage adapter can only access the mounted challenge.",
          { recordId: id, challengeId: record.challengeId, mountedChallengeId },
        );
      }
      return clone(record);
    },

    async putRecord(record) {
      if (!isPlainObject(record)) {
        throw createStorageError(
          STORAGE_ERROR_CODES.VALIDATION,
          "putRecord requires a record object.",
        );
      }

      const challengeId = requireMountedChallenge(
        mountedChallengeId,
        record.challengeId ?? mountedChallengeId,
      );
      rejectPreviewerId(challengeId);

      const kind = String(record.kind ?? "").trim();
      if (!kind) {
        throw createStorageError(
          STORAGE_ERROR_CODES.VALIDATION,
          "kind is required.",
        );
      }
      if (!isPlainObject(record.data)) {
        throw createStorageError(
          STORAGE_ERROR_CODES.VALIDATION,
          "data must be an object.",
        );
      }

      const recordId = record.recordId
        ? requireId(record.recordId, "recordId")
        : crypto.randomUUID();

      const storedRecord = await enqueueWrite(async () => {
        const db = requireStorage();
        const timestamp = nowIso();
        return runTransaction(db, writeStores, "readwrite", (ctx, helpers) => {
          rejectTombstonedWrite(ctx, helpers, challengeId, recordId, () => {
          readLiveChallenge(ctx, helpers, challengeId, boundSystemId, () => {
            helpers.request(ctx.store(storeName).get(recordId), (existing) => {
              if (existing) {
                if (existing.challengeId !== mountedChallengeId) {
                  helpers.fail(
                    createStorageError(
                      STORAGE_ERROR_CODES.FORBIDDEN,
                      "This storage adapter can only access the mounted challenge.",
                    ),
                  );
                  return;
                }
                if (record.revision === undefined || record.revision === null) {
                  helpers.fail(
                    createStorageError(
                      STORAGE_ERROR_CODES.CONFLICT,
                      "putRecord updates require the current revision.",
                      {
                        recordId,
                        expectedRevision: record.revision,
                        actualRevision: existing.revision,
                      },
                    ),
                  );
                  return;
                }
                try {
                  requireRevisionMatch(existing, record.revision, recordId);
                } catch (error) {
                  helpers.fail(error);
                  return;
                }
              } else if (record.revision !== undefined && record.revision !== null) {
                helpers.fail(
                  createStorageError(
                    STORAGE_ERROR_CODES.NOT_FOUND,
                    `Record ${recordId} was not found.`,
                  ),
                );
                return;
              }

              const stored = {
                recordId,
                challengeId,
                systemId: boundSystemId,
                kind,
                data: clone(record.data),
                revision: existing ? existing.revision + 1 : 1,
                createdAt: existing ? existing.createdAt : timestamp,
                updatedAt: timestamp,
              };

              helpers.request(ctx.store(storeName).put(stored), () => {
                appendJournalEntry(
                  ctx,
                  helpers,
                  {
                    recordedAt: timestamp,
                    operation: existing ? "update" : "create",
                    entityType: "module-record",
                    entityId: stored.recordId,
                    challengeId: stored.challengeId,
                    systemId: stored.systemId,
                    storeName,
                    revision: stored.revision,
                    payload: clone(stored),
                  },
                  () => helpers.succeed(clone(stored)),
                );
              });
            });
          });
          });
        });
      });
      notifyLocalChange();
      return storedRecord;
    },

    async deleteRecord(recordId) {
      const id = requireId(recordId, "recordId");

      const deletedRecord = await enqueueWrite(async () => {
        const db = requireStorage();
        const timestamp = nowIso();
        return runTransaction(db, writeStores, "readwrite", (ctx, helpers) => {
          helpers.request(ctx.store(storeName).get(id), (existing) => {
            if (!existing) {
              helpers.fail(
                createStorageError(
                  STORAGE_ERROR_CODES.NOT_FOUND,
                  `Record ${id} was not found.`,
                ),
              );
              return;
            }
            if (
              existing.systemId !== boundSystemId ||
              existing.challengeId !== mountedChallengeId
            ) {
              helpers.fail(
                createStorageError(
                  STORAGE_ERROR_CODES.FORBIDDEN,
                  "This storage adapter can only access the mounted challenge.",
                ),
              );
              return;
            }

            rejectTombstonedWrite(ctx, helpers, existing.challengeId, existing.recordId, () => {
              readLiveChallenge(ctx, helpers, existing.challengeId, boundSystemId, () => {
                helpers.request(ctx.store(storeName).delete(id), () => {
                  writeModuleRecordTombstone(ctx, helpers, existing, timestamp, () => {
                    appendJournalEntry(
                      ctx,
                      helpers,
                      {
                        recordedAt: timestamp,
                        operation: "delete",
                        entityType: "module-record",
                        entityId: existing.recordId,
                        challengeId: existing.challengeId,
                        systemId: existing.systemId,
                        storeName,
                        revision: existing.revision,
                        payload: {
                          recordId: existing.recordId,
                          challengeId: existing.challengeId,
                          systemId: existing.systemId,
                          revision: existing.revision,
                        },
                      },
                      () => helpers.succeed(undefined),
                    );
                  });
                });
              });
            });
          });
        });
      });
      notifyLocalChange();
      return deletedRecord;
    },

    async listByChallenge(challengeId, { kind, cursor, limit } = {}) {
      const id = requireMountedChallenge(mountedChallengeId, challengeId);
      const pageSize = Math.min(
        Math.max(Number.isInteger(limit) ? limit : DEFAULT_LIST_LIMIT, 1),
        MAX_LIST_LIMIT,
      );
      const db = requireStorage();
      const rows = await runTransaction(db, storeName, "readonly", (ctx, helpers) => {
        helpers.request(
          ctx.store(storeName).index("byChallengeId").getAll(id),
          (records) => helpers.succeed(records),
        );
      });

      const filtered = rows
        .filter((record) => record.systemId === boundSystemId)
        .filter((record) => (kind ? record.kind === kind : true))
        .sort((left, right) => String(left.recordId).localeCompare(String(right.recordId)));

      const start = cursor
        ? filtered.findIndex((record) => record.recordId > String(cursor))
        : 0;
      const sliceStart = start < 0 ? filtered.length : start;
      const page = filtered.slice(sliceStart, sliceStart + pageSize);
      const nextCursor =
        sliceStart + pageSize < filtered.length
          ? page[page.length - 1]?.recordId ?? null
          : null;

      return {
        records: page.map((record) => clone(record)),
        nextCursor,
      };
    },
  };
}

export async function listModuleRecordsForChallenge(storeName, challengeId) {
  const db = requireStorage();
  return runTransaction(db, storeName, "readonly", (ctx, helpers) => {
    helpers.request(
      ctx.store(storeName).index("byChallengeId").getAll(challengeId),
      (records) => helpers.succeed(records),
    );
  });
}
