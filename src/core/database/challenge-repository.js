import { isModuleAvailable } from "../modules/module-registry.js";
import { getModuleRuntime } from "../modules/module-runtime.js";
import { runTransaction } from "./idb.js";
import {
  appendJournalEntry,
  requireNotTombstoned,
  writeChallengeTombstone,
  writeModuleRecordTombstone,
} from "./journal.js";
import {
  getLearniumDatabase,
  isStorageStale,
} from "./learnium-db.js";
import {
  CHALLENGE_WRITE_STORES,
  CHALLENGES_STORE,
  cascadeDeleteStores,
  storeNameForSystemId,
} from "./schema.js";
import {
  STORAGE_ERROR_CODES,
  createStorageError,
} from "./storage-errors.js";
import { enqueueWrite } from "./write-queue.js";
import { notifyLocalChange } from "../sync/sync-events.js";

const ALLOWED_STATUSES = new Set(["active", "completed"]);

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

function requireChallengeId(challengeId) {
  const id = String(challengeId ?? "").trim();
  if (!id) {
    throw createStorageError(
      STORAGE_ERROR_CODES.VALIDATION,
      "challengeId is required.",
    );
  }
  return id;
}

function normalizeTitle(title) {
  const value = String(title ?? "").trim();
  if (!value) {
    throw createStorageError(
      STORAGE_ERROR_CODES.VALIDATION,
      "Challenge title is required.",
    );
  }
  return value;
}

function normalizeSystemId(systemId) {
  const value = String(systemId ?? "").trim();
  if (!value) {
    throw createStorageError(
      STORAGE_ERROR_CODES.VALIDATION,
      "Challenge systemId is required.",
    );
  }
  return value;
}

function normalizeDescription(description) {
  if (description === undefined) return undefined;
  return String(description).trim();
}

function cloneRecord(record) {
  return record ? { ...record } : null;
}

function requireRevisionMatch(existing, expectedRevision) {
  if (expectedRevision === undefined || expectedRevision === null) {
    return;
  }
  if (existing.revision !== expectedRevision) {
    throw createStorageError(
      STORAGE_ERROR_CODES.CONFLICT,
      "This challenge changed in another tab. Reload and try again.",
      {
        challengeId: existing.challengeId,
        expectedRevision,
        actualRevision: existing.revision,
      },
    );
  }
}

function readChallenge(ctx, helpers, id, onFound) {
  helpers.request(ctx.store(CHALLENGES_STORE).get(id), (existing) => {
    if (!existing) {
      helpers.fail(
        createStorageError(
          STORAGE_ERROR_CODES.NOT_FOUND,
          `Challenge ${id} was not found.`,
        ),
      );
      return;
    }
    onFound(existing);
  });
}

export async function listChallenges() {
  const db = requireStorage();
  const records = await runTransaction(db, CHALLENGES_STORE, "readonly", (ctx, helpers) => {
    helpers.request(ctx.store(CHALLENGES_STORE).getAll(), (rows) => {
      helpers.succeed(rows);
    });
  });
  return records.map((record) => cloneRecord(record));
}

export async function getChallenge(challengeId) {
  const id = requireChallengeId(challengeId);
  const db = requireStorage();
  const record = await runTransaction(db, CHALLENGES_STORE, "readonly", (ctx, helpers) => {
    helpers.request(ctx.store(CHALLENGES_STORE).get(id), (row) => {
      helpers.succeed(row || null);
    });
  });
  return cloneRecord(record);
}

export async function createChallenge({ title, systemId, description } = {}) {
  const normalizedTitle = normalizeTitle(title);
  const normalizedSystemId = normalizeSystemId(systemId);
  if (!isModuleAvailable(normalizedSystemId)) {
    throw createStorageError(
      STORAGE_ERROR_CODES.VALIDATION,
      "Choose a registered and available module.",
    );
  }

  const timestamp = nowIso();
  const record = {
    challengeId: crypto.randomUUID(),
    title: normalizedTitle,
    systemId: normalizedSystemId,
    status: "active",
    revision: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  const normalizedDescription = normalizeDescription(description);
  if (normalizedDescription !== undefined) {
    record.description = normalizedDescription;
  }

  const created = await enqueueWrite(async () => {
    const db = requireStorage();
    return runTransaction(db, CHALLENGE_WRITE_STORES, "readwrite", (ctx, helpers) => {
      requireNotTombstoned(ctx, helpers, "challenge", record.challengeId, () => {
        helpers.request(ctx.store(CHALLENGES_STORE).add(record), () => {
          appendJournalEntry(
            ctx,
            helpers,
            {
              recordedAt: timestamp,
              operation: "create",
              entityType: "challenge",
              entityId: record.challengeId,
              challengeId: record.challengeId,
              systemId: record.systemId,
              storeName: CHALLENGES_STORE,
              revision: record.revision,
              payload: cloneRecord(record),
            },
            () => helpers.succeed(cloneRecord(record)),
          );
        });
      });
    });
  });
  notifyLocalChange();
  return created;
}

export async function updateChallenge(challengeId, { title, description, revision } = {}) {
  const id = requireChallengeId(challengeId);

  const updatedChallenge = await enqueueWrite(async () => {
    const db = requireStorage();
    return runTransaction(db, CHALLENGE_WRITE_STORES, "readwrite", (ctx, helpers) => {
      requireNotTombstoned(ctx, helpers, "challenge", id, () => {
        readChallenge(ctx, helpers, id, (existing) => {
          try {
            requireRevisionMatch(existing, revision);
          } catch (error) {
            helpers.fail(error);
            return;
          }

          const timestamp = nowIso();
          const updated = {
            ...existing,
            title: title === undefined ? existing.title : normalizeTitle(title),
            systemId: existing.systemId,
            revision: existing.revision + 1,
            updatedAt: timestamp,
          };

          if (description !== undefined) {
            updated.description = normalizeDescription(description);
          }

          helpers.request(ctx.store(CHALLENGES_STORE).put(updated), () => {
            appendJournalEntry(
              ctx,
              helpers,
              {
                recordedAt: timestamp,
                operation: "update",
                entityType: "challenge",
                entityId: updated.challengeId,
                challengeId: updated.challengeId,
                systemId: updated.systemId,
                storeName: CHALLENGES_STORE,
                revision: updated.revision,
                payload: cloneRecord(updated),
              },
              () => helpers.succeed(cloneRecord(updated)),
            );
          });
        });
      });
    });
  });
  notifyLocalChange();
  return updatedChallenge;
}

export async function setChallengeStatus(challengeId, status, { revision } = {}) {
  const id = requireChallengeId(challengeId);
  if (!ALLOWED_STATUSES.has(status)) {
    throw createStorageError(
      STORAGE_ERROR_CODES.VALIDATION,
      "Challenge status must be active or completed.",
    );
  }

  const updatedStatus = await enqueueWrite(async () => {
    const db = requireStorage();
    return runTransaction(db, CHALLENGE_WRITE_STORES, "readwrite", (ctx, helpers) => {
      requireNotTombstoned(ctx, helpers, "challenge", id, () => {
        readChallenge(ctx, helpers, id, (existing) => {
          try {
            requireRevisionMatch(existing, revision);
          } catch (error) {
            helpers.fail(error);
            return;
          }

          const timestamp = nowIso();
          const updated = {
            ...existing,
            status,
            systemId: existing.systemId,
            revision: existing.revision + 1,
            updatedAt: timestamp,
          };

          helpers.request(ctx.store(CHALLENGES_STORE).put(updated), () => {
            appendJournalEntry(
              ctx,
              helpers,
              {
                recordedAt: timestamp,
                operation: "update",
                entityType: "challenge",
                entityId: updated.challengeId,
                challengeId: updated.challengeId,
                systemId: updated.systemId,
                storeName: CHALLENGES_STORE,
                revision: updated.revision,
                payload: cloneRecord(updated),
              },
              () => helpers.succeed(cloneRecord(updated)),
            );
          });
        });
      });
    });
  });
  notifyLocalChange();
  return updatedStatus;
}

function deleteModuleRecords(ctx, helpers, storeName, records, timestamp, index, onDone) {
  if (index >= records.length) {
    onDone();
    return;
  }

  const record = records[index];
  helpers.request(ctx.store(storeName).delete(record.recordId), () => {
    writeModuleRecordTombstone(ctx, helpers, record, timestamp, () => {
      appendJournalEntry(
        ctx,
        helpers,
        {
          recordedAt: timestamp,
          operation: "delete",
          entityType: "module-record",
          entityId: record.recordId,
          challengeId: record.challengeId,
          systemId: record.systemId,
          storeName,
          revision: record.revision,
          payload: {
            recordId: record.recordId,
            challengeId: record.challengeId,
            systemId: record.systemId,
            revision: record.revision,
          },
        },
        () => deleteModuleRecords(ctx, helpers, storeName, records, timestamp, index + 1, onDone),
      );
    });
  });
}

async function unmountIfOpen(challengeId) {
  try {
    const runtime = getModuleRuntime();
    if (runtime.getState().challengeId === challengeId) {
      await runtime.unmount();
    }
  } catch {
    // Unmount is best-effort; the coordinated delete still runs.
  }
}

export async function deleteChallenge(challengeId, { revision } = {}) {
  const id = requireChallengeId(challengeId);
  await unmountIfOpen(id);

  const deleted = await enqueueWrite(async () => {
    const db = requireStorage();
    const existing = await getChallenge(id);
    if (!existing) {
      throw createStorageError(
        STORAGE_ERROR_CODES.NOT_FOUND,
        `Challenge ${id} was not found.`,
      );
    }

    const storeName = storeNameForSystemId(existing.systemId);
    const writeStores = cascadeDeleteStores(existing.systemId);

    return runTransaction(db, writeStores, "readwrite", (ctx, helpers) => {
      requireNotTombstoned(ctx, helpers, "challenge", id, () => {
      readChallenge(ctx, helpers, id, (current) => {
        try {
          requireRevisionMatch(current, revision);
        } catch (error) {
          helpers.fail(error);
          return;
        }

        const timestamp = nowIso();
        const finishChallengeDelete = () => {
          helpers.request(ctx.store(CHALLENGES_STORE).delete(id), () => {
            writeChallengeTombstone(ctx, helpers, current, timestamp, () => {
              appendJournalEntry(
                ctx,
                helpers,
                {
                  recordedAt: timestamp,
                  operation: "delete",
                  entityType: "challenge",
                  entityId: current.challengeId,
                  challengeId: current.challengeId,
                  systemId: current.systemId,
                  storeName: CHALLENGES_STORE,
                  revision: current.revision,
                  payload: {
                    challengeId: current.challengeId,
                    systemId: current.systemId,
                    revision: current.revision,
                  },
                },
                () => helpers.succeed(cloneRecord(current)),
              );
            });
          });
        };

        if (!storeName) {
          finishChallengeDelete();
          return;
        }

        helpers.request(
          ctx.store(storeName).index("byChallengeId").getAll(id),
          (records) => {
            deleteModuleRecords(ctx, helpers, storeName, records, timestamp, 0, finishChallengeDelete);
          },
        );
      });
      });
    });
  });
  notifyLocalChange();
  return deleted;
}
