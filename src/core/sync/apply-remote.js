import { runTransaction } from "../database/idb.js";
import {
  getLearniumDatabase,
  isStorageStale,
} from "../database/learnium-db.js";
import {
  APPLIED_REMOTE_STORE,
  CHALLENGES_STORE,
  CHESS_ENTRIES_STORE,
  GL_ENTRIES_STORE,
  SYNC_CONFLICTS_STORE,
  TOMBSTONES_STORE,
} from "../database/schema.js";
import {
  STORAGE_ERROR_CODES,
  createStorageError,
} from "../database/storage-errors.js";
import { enqueueWrite } from "../database/write-queue.js";
import { writeAppliedRemote } from "./applied-remote.js";
import { recordConflict } from "./conflicts.js";
import { readSyncCursors, writeSyncCursors } from "./sync-cursors.js";

const APPLY_STORES = Object.freeze([
  CHALLENGES_STORE,
  CHESS_ENTRIES_STORE,
  GL_ENTRIES_STORE,
  TOMBSTONES_STORE,
  APPLIED_REMOTE_STORE,
  SYNC_CONFLICTS_STORE,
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

function storeForSystemId(systemId) {
  if (systemId === "chess") return CHESS_ENTRIES_STORE;
  if (systemId === "general-learning") return GL_ENTRIES_STORE;
  return null;
}

function payloadsDiffer(left, right) {
  return JSON.stringify(left ?? null) !== JSON.stringify(right ?? null);
}

function applyStoresFor(db) {
  const names = new Set(APPLY_STORES);
  for (const storeName of db.objectStoreNames) {
    if (
      storeName !== "syncMeta" &&
      storeName !== "syncOutbox" &&
      storeName !== "modules" &&
      storeName !== "settings" &&
      storeName !== "changeJournal"
    ) {
      names.add(storeName);
    }
  }
  return [...names];
}

async function conflictAndKeepLocal(entry, localPayload, remotePayload, extra = {}) {
  const cursors = await readSyncCursors();
  await recordConflict({
    entityType: entry.entityType,
    entityId: entry.entityId,
    challengeId: entry.challengeId,
    localRevision: localPayload?.revision ?? extra.localRevision ?? null,
    remoteRevision: remotePayload?.revision ?? entry.revision ?? extra.remoteRevision ?? null,
    localDeviceId: cursors.deviceId,
    remoteDeviceId: entry.deviceId ?? extra.remoteDeviceId ?? null,
    localPayload,
    remotePayload,
    localTombstone: extra.localTombstone ?? null,
    remoteTombstone: extra.remoteTombstone ?? null,
    remoteFileId: extra.remoteFileId ?? null,
  });
}

async function preserveUnknownModuleData(entry) {
  const cursors = await readSyncCursors();
  const preserved = Array.isArray(cursors.preservedUnknownModuleData)
    ? cursors.preservedUnknownModuleData
    : [];
  preserved.push({
    preservedAt: new Date().toISOString(),
    entry,
  });
  await writeSyncCursors({ preservedUnknownModuleData: preserved });
}

export async function applySnapshotStores(snapshot, { joinWithoutReplacing = false } = {}) {
  const stores = snapshot?.stores || {};
  const db = requireStorage();
  const storeNames = applyStoresFor(db);
  const overlaps = [];

  await enqueueWrite(async () =>
    runTransaction(db, storeNames, "readwrite", (ctx, helpers) => {
      const challenges = stores.challenges || [];
      const knownRecords = [
        ...(stores.chessEntries || []).map((row) => ({ ...row, storeName: CHESS_ENTRIES_STORE })),
        ...(stores.glEntries || []).map((row) => ({ ...row, storeName: GL_ENTRIES_STORE })),
      ];
      const extraRecords = Object.entries(stores)
        .filter(
          ([storeName]) =>
            ![
              "challenges",
              "modules",
              "settings",
              "chessEntries",
              "glEntries",
              "tombstones",
              "changeJournal",
              "syncMeta",
            ].includes(storeName),
        )
        .flatMap(([storeName, rows]) =>
          (rows || []).map((row) => ({ ...row, storeName })),
        );
      const records = [...knownRecords, ...extraRecords];
      const tombstones = stores.tombstones || [];
      const missingStores = extraRecords
        .filter((record) => !db.objectStoreNames.contains(record.storeName))
        .map((record) => record);

      const writeTombstones = (index, next) => {
        if (index >= tombstones.length) {
          next();
          return;
        }
        const tombstone = tombstones[index];
        helpers.request(
          ctx.store(TOMBSTONES_STORE).index("byEntity").get([
            tombstone.entityType,
            tombstone.entityId,
          ]),
          (existing) => {
            if (existing) {
              writeTombstones(index + 1, next);
              return;
            }
            helpers.request(ctx.store(TOMBSTONES_STORE).put(tombstone), () => {
              writeTombstones(index + 1, next);
            });
          },
        );
      };

      const writeRecords = (index) => {
        if (index >= records.length) {
          helpers.succeed({ applied: true, missingStores });
          return;
        }
        const record = records[index];
        if (!db.objectStoreNames.contains(record.storeName)) {
          writeRecords(index + 1);
          return;
        }
        helpers.request(ctx.store(CHALLENGES_STORE).get(record.challengeId), (parent) => {
          helpers.request(
            ctx.store(TOMBSTONES_STORE).index("byEntity").get(["challenge", record.challengeId]),
            (parentTombstone) => {
              if (!parent || parentTombstone) {
                writeRecords(index + 1);
                return;
              }
              helpers.request(
                ctx.store(TOMBSTONES_STORE).index("byEntity").get([
                  "module-record",
                  record.recordId,
                ]),
                (recordTombstone) => {
                  if (recordTombstone) {
                    writeRecords(index + 1);
                    return;
                  }
                  helpers.request(ctx.store(record.storeName).get(record.recordId), (existing) => {
                    if (existing) {
                      if (joinWithoutReplacing && payloadsDiffer(existing, record)) {
                        overlaps.push({
                          entityType: "module-record",
                          entityId: record.recordId,
                          challengeId: record.challengeId,
                          local: existing,
                          remote: record,
                        });
                      }
                      writeRecords(index + 1);
                      return;
                    }
                    helpers.request(ctx.store(record.storeName).put(record), () => {
                      writeRecords(index + 1);
                    });
                  });
                },
              );
            },
          );
        });
      };

      const writeChallenges = (index) => {
        if (index >= challenges.length) {
          writeRecords(0);
          return;
        }
        const challenge = challenges[index];
        helpers.request(
          ctx.store(TOMBSTONES_STORE).index("byEntity").get([
            "challenge",
            challenge.challengeId,
          ]),
          (tombstone) => {
            if (tombstone) {
              writeChallenges(index + 1);
              return;
            }
            helpers.request(ctx.store(CHALLENGES_STORE).get(challenge.challengeId), (existing) => {
              if (existing) {
                if (joinWithoutReplacing && payloadsDiffer(existing, challenge)) {
                  overlaps.push({
                    entityType: "challenge",
                    entityId: challenge.challengeId,
                    challengeId: challenge.challengeId,
                    local: existing,
                    remote: challenge,
                  });
                }
                writeChallenges(index + 1);
                return;
              }
              helpers.request(ctx.store(CHALLENGES_STORE).put(challenge), () => {
                writeChallenges(index + 1);
              });
            });
          },
        );
      };

      writeTombstones(0, () => writeChallenges(0));
    }),
  );

  for (const overlap of overlaps) {
    await conflictAndKeepLocal(
      {
        entityType: overlap.entityType,
        entityId: overlap.entityId,
        challengeId: overlap.challengeId,
      },
      overlap.local,
      overlap.remote,
    );
  }

  const missing = Object.entries(stores).filter(
    ([storeName]) =>
      ![
        "challenges",
        "modules",
        "settings",
        "chessEntries",
        "glEntries",
        "tombstones",
        "changeJournal",
        "syncMeta",
      ].includes(storeName) && !db.objectStoreNames.contains(storeName),
  );
  if (missing.length > 0) {
    const cursors = await readSyncCursors();
    await writeSyncCursors({
      preservedUnknownModuleData: [
        ...(Array.isArray(cursors.preservedUnknownModuleData)
          ? cursors.preservedUnknownModuleData
          : []),
        { preservedAt: new Date().toISOString(), stores: Object.fromEntries(missing) },
      ],
    });
  }

  return { applied: true };
}

export async function applyTombstonePack(pack, { fileId } = {}) {
  const tombstones = pack?.tombstones || [];
  const results = [];
  for (const tombstone of tombstones) {
    results.push(await applyRemoteTombstone(tombstone, { fileId, deviceId: pack.deviceId }));
  }
  return results;
}

async function applyRemoteTombstone(tombstone, { fileId, deviceId }) {
  const db = requireStorage();
  const storeName =
    tombstone.entityType === "challenge"
      ? CHALLENGES_STORE
      : storeForSystemId(tombstone.systemId) || tombstone.storeName;

  if (tombstone.entityType === "module-record" && (!storeName || !db.objectStoreNames.contains(storeName))) {
    await preserveUnknownModuleData({ tombstone, fileId });
    return { entityId: tombstone.entityId, status: "preserved-unknown-module" };
  }

  return enqueueWrite(async () =>
    runTransaction(db, applyStoresFor(db), "readwrite", (ctx, helpers) => {
      helpers.request(
        ctx.store(TOMBSTONES_STORE).index("byEntity").get([
          tombstone.entityType,
          tombstone.entityId,
        ]),
        (existingTombstone) => {
          const liveStore = tombstone.entityType === "challenge" ? CHALLENGES_STORE : storeName;
          helpers.request(ctx.store(liveStore).get(tombstone.entityId), (local) => {
            if (!local) {
              if (!existingTombstone) {
                helpers.request(ctx.store(TOMBSTONES_STORE).put(tombstone), () => {
                  helpers.succeed({ entityId: tombstone.entityId, status: "tombstoned-missing" });
                });
                return;
              }
              helpers.succeed({ entityId: tombstone.entityId, status: "already-absent" });
              return;
            }
            if (local.revision > (tombstone.deletedRevision || 0)) {
              helpers.succeed({
                entityId: tombstone.entityId,
                status: "conflict",
                local,
                remoteTombstone: tombstone,
              });
              return;
            }
            helpers.request(ctx.store(liveStore).delete(tombstone.entityId), () => {
              helpers.request(
                ctx.store(TOMBSTONES_STORE).put({
                  ...tombstone,
                  tombstoneId: existingTombstone?.tombstoneId || tombstone.tombstoneId || crypto.randomUUID(),
                }),
                () => helpers.succeed({ entityId: tombstone.entityId, status: "deleted" }),
              );
            });
          });
        },
      );
    }),
  ).then(async (result) => {
    if (result.status === "conflict") {
      await conflictAndKeepLocal(
        {
          entityType: tombstone.entityType,
          entityId: tombstone.entityId,
          challengeId: tombstone.challengeId,
          deviceId,
          revision: tombstone.deletedRevision,
        },
        result.local,
        null,
        { remoteTombstone: tombstone, remoteFileId: fileId, remoteDeviceId: deviceId },
      );
      return { entityId: tombstone.entityId, status: "conflict" };
    }
    return result;
  });
}

export async function applyJournalPack(pack, { fileId, joinWithoutReplacing = false } = {}) {
  const entries = [...(pack.entries || [])].sort((left, right) => left.seq - right.seq);
  const results = [];

  for (const entry of entries) {
    const already = await new Promise((resolve, reject) => {
      const db = requireStorage();
      runTransaction(db, APPLIED_REMOTE_STORE, "readonly", (ctx, helpers) => {
        helpers.request(
          ctx.store(APPLIED_REMOTE_STORE).get(`${entry.deviceId}:${entry.journalId}`),
          (row) => helpers.succeed(Boolean(row)),
        );
      }).then(resolve, reject);
    });
    if (already) {
      results.push({ journalId: entry.journalId, status: "duplicate" });
      continue;
    }

    const outcome = await applyJournalEntry(entry, fileId, joinWithoutReplacing);
    results.push(outcome);
  }

  return results;
}

async function applyJournalEntry(entry, fileId, joinWithoutReplacing) {
  const db = requireStorage();
  const storeName =
    entry.entityType === "challenge"
      ? CHALLENGES_STORE
      : storeForSystemId(entry.systemId) || entry.storeName;

  if (entry.entityType === "module-record" && (!storeName || !db.objectStoreNames.contains(storeName))) {
    await preserveUnknownModuleData(entry);
    return { journalId: entry.journalId, status: "preserved-unknown-module" };
  }

  return enqueueWrite(async () =>
    runTransaction(db, applyStoresFor(db), "readwrite", (ctx, helpers) => {
      const finish = (status) => {
        writeAppliedRemote(
          ctx,
          helpers,
          { deviceId: entry.deviceId, journalId: entry.journalId, fileId },
          () => helpers.succeed({ journalId: entry.journalId, status }),
        );
      };

      helpers.request(
        ctx.store(TOMBSTONES_STORE).index("byEntity").get([entry.entityType, entry.entityId]),
        (tombstone) => {
          if (entry.operation === "delete") {
            if (entry.entityType === "challenge") {
              helpers.request(ctx.store(CHALLENGES_STORE).get(entry.entityId), (local) => {
                if (!local) {
                  if (!tombstone) {
                    helpers.request(
                      ctx.store(TOMBSTONES_STORE).put({
                        tombstoneId: crypto.randomUUID(),
                        entityType: "challenge",
                        entityId: entry.entityId,
                        challengeId: entry.entityId,
                        systemId: entry.systemId,
                        deletedAt: entry.recordedAt,
                        deletedRevision: entry.revision,
                      }),
                      () => finish("tombstoned-missing"),
                    );
                    return;
                  }
                  finish("already-absent");
                  return;
                }
                if (local.revision > entry.revision) {
                  helpers.succeed({
                    journalId: entry.journalId,
                    status: "conflict",
                    local,
                    remote: entry.payload,
                  });
                  return;
                }
                const cascadeStores = [CHESS_ENTRIES_STORE, GL_ENTRIES_STORE].filter((name) =>
                  db.objectStoreNames.contains(name),
                );
                const deleteRecords = (storeIndex) => {
                  if (storeIndex >= cascadeStores.length) {
                    helpers.request(ctx.store(CHALLENGES_STORE).delete(entry.entityId), () => {
                      helpers.request(
                        ctx.store(TOMBSTONES_STORE).put({
                          tombstoneId: tombstone?.tombstoneId || crypto.randomUUID(),
                          entityType: "challenge",
                          entityId: entry.entityId,
                          challengeId: entry.entityId,
                          systemId: entry.systemId,
                          deletedAt: entry.recordedAt,
                          deletedRevision: entry.revision,
                        }),
                        () => finish("deleted"),
                      );
                    });
                    return;
                  }
                  const recordStore = cascadeStores[storeIndex];
                  helpers.request(
                    ctx.store(recordStore).index("byChallengeId").getAll(entry.entityId),
                    (rows) => {
                      const deleteNext = (rowIndex) => {
                        if (rowIndex >= rows.length) {
                          deleteRecords(storeIndex + 1);
                          return;
                        }
                        const record = rows[rowIndex];
                        helpers.request(ctx.store(recordStore).delete(record.recordId), () => {
                          helpers.request(
                            ctx.store(TOMBSTONES_STORE).put({
                              tombstoneId: crypto.randomUUID(),
                              entityType: "module-record",
                              entityId: record.recordId,
                              challengeId: record.challengeId,
                              systemId: record.systemId,
                              deletedAt: entry.recordedAt,
                              deletedRevision: record.revision,
                            }),
                            () => deleteNext(rowIndex + 1),
                          );
                        });
                      };
                      deleteNext(0);
                    },
                  );
                };
                deleteRecords(0);
              });
              return;
            }

            helpers.request(ctx.store(storeName).get(entry.entityId), (local) => {
              if (!local) {
                if (!tombstone) {
                  helpers.request(
                    ctx.store(TOMBSTONES_STORE).put({
                      tombstoneId: crypto.randomUUID(),
                      entityType: "module-record",
                      entityId: entry.entityId,
                      challengeId: entry.challengeId,
                      systemId: entry.systemId,
                      deletedAt: entry.recordedAt,
                      deletedRevision: entry.revision,
                    }),
                    () => finish("tombstoned-missing"),
                  );
                  return;
                }
                finish("already-absent");
                return;
              }
              if (local.revision > entry.revision) {
                helpers.succeed({
                  journalId: entry.journalId,
                  status: "conflict",
                  local,
                  remote: entry.payload,
                });
                return;
              }
              helpers.request(ctx.store(storeName).delete(entry.entityId), () => {
                helpers.request(
                  ctx.store(TOMBSTONES_STORE).put({
                    tombstoneId: tombstone?.tombstoneId || crypto.randomUUID(),
                    entityType: "module-record",
                    entityId: entry.entityId,
                    challengeId: entry.challengeId,
                    systemId: entry.systemId,
                    deletedAt: entry.recordedAt,
                    deletedRevision: entry.revision,
                  }),
                  () => finish("deleted"),
                );
              });
            });
            return;
          }

          if (tombstone) {
            finish("tombstoned");
            return;
          }

          if (entry.entityType === "module-record") {
            helpers.request(ctx.store(CHALLENGES_STORE).get(entry.challengeId), (parent) => {
              if (!parent) {
                finish("missing-parent");
                return;
              }
              helpers.request(ctx.store(storeName).get(entry.entityId), (local) => {
                applyLiveEntity(
                  ctx,
                  helpers,
                  storeName,
                  entry,
                  local,
                  fileId,
                  finish,
                  joinWithoutReplacing,
                );
              });
            });
            return;
          }

          helpers.request(ctx.store(CHALLENGES_STORE).get(entry.entityId), (local) => {
            applyLiveEntity(
              ctx,
              helpers,
              CHALLENGES_STORE,
              entry,
              local,
              fileId,
              finish,
              joinWithoutReplacing,
            );
          });
        },
      );
    }),
  ).then(async (result) => {
    if (result.status === "conflict") {
      await conflictAndKeepLocal(entry, result.local, entry.payload, { remoteFileId: fileId });
      const db2 = requireStorage();
      await enqueueWrite(() =>
        runTransaction(db2, APPLIED_REMOTE_STORE, "readwrite", (ctx, helpers) => {
          writeAppliedRemote(
            ctx,
            helpers,
            { deviceId: entry.deviceId, journalId: entry.journalId, fileId },
            () => helpers.succeed(true),
          );
        }),
      );
      return { journalId: entry.journalId, status: "conflict" };
    }
    return result;
  });
}

function applyLiveEntity(ctx, helpers, storeName, entry, local, fileId, finish, joinWithoutReplacing) {
  const remote = entry.payload;
  if (!local) {
    helpers.request(ctx.store(storeName).put(remote), () => finish("imported"));
    return;
  }
  if (joinWithoutReplacing) {
    if (payloadsDiffer(local, remote)) {
      helpers.succeed({
        journalId: entry.journalId,
        status: "conflict",
        local,
        remote,
      });
      return;
    }
    finish("unchanged");
    return;
  }
  if (!payloadsDiffer(local, remote) || local.revision >= remote.revision) {
    if (payloadsDiffer(local, remote) && local.revision !== remote.revision - 1) {
      helpers.succeed({
        journalId: entry.journalId,
        status: "conflict",
        local,
        remote,
      });
      return;
    }
    if (!payloadsDiffer(local, remote)) {
      finish("unchanged");
      return;
    }
  }
  if (local.revision === remote.revision - 1) {
    helpers.request(ctx.store(storeName).put(remote), () => finish("updated"));
    return;
  }
  helpers.succeed({
    journalId: entry.journalId,
    status: "conflict",
    local,
    remote,
  });
}
