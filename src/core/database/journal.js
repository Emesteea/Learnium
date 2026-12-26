import {
  CHANGE_JOURNAL_STORE,
  SYNC_META_STORE,
  TOMBSTONES_STORE,
} from "./schema.js";
import {
  STORAGE_ERROR_CODES,
  createStorageError,
} from "./storage-errors.js";

function readMeta(ctx, helpers, key, onValue) {
  helpers.request(ctx.store(SYNC_META_STORE).get(key), (row) => {
    onValue(row ? row.value : undefined, row);
  });
}

function writeMeta(ctx, helpers, key, value, timestamp, onDone) {
  helpers.request(
    ctx.store(SYNC_META_STORE).put({
      key,
      value,
      updatedAt: timestamp,
    }),
    () => onDone(),
  );
}

export function appendJournalEntry(ctx, helpers, entry, onDone) {
  const timestamp = entry.recordedAt;
  readMeta(ctx, helpers, "journalSeq", (currentSeq) => {
    readMeta(ctx, helpers, "deviceId", (deviceId) => {
      const seq = Number.isInteger(currentSeq) ? currentSeq + 1 : 1;
      const journalRow = {
        journalId: crypto.randomUUID(),
        seq,
        recordedAt: timestamp,
        deviceId: deviceId || null,
        operation: entry.operation,
        entityType: entry.entityType,
        entityId: entry.entityId,
        challengeId: entry.challengeId ?? null,
        systemId: entry.systemId ?? null,
        storeName: entry.storeName,
        revision: entry.revision,
        payload: entry.payload,
      };

      helpers.request(ctx.store(CHANGE_JOURNAL_STORE).add(journalRow), () => {
        writeMeta(ctx, helpers, "journalSeq", seq, timestamp, () => {
          onDone(journalRow);
        });
      });
    });
  });
}

export function readTombstone(ctx, helpers, entityType, entityId, onResult) {
  helpers.request(
    ctx.store(TOMBSTONES_STORE).index("byEntity").get([entityType, entityId]),
    (row) => onResult(row || null),
  );
}

export function requireNotTombstoned(ctx, helpers, entityType, entityId, onClear) {
  readTombstone(ctx, helpers, entityType, entityId, (row) => {
    if (row) {
      helpers.fail(
        createStorageError(
          STORAGE_ERROR_CODES.FORBIDDEN,
          "This id was deleted and cannot be reused.",
          { entityType, entityId },
        ),
      );
      return;
    }
    onClear();
  });
}

export function writeTombstone(ctx, helpers, tombstone, onDone) {
  const row = {
    tombstoneId: crypto.randomUUID(),
    entityType: tombstone.entityType,
    entityId: tombstone.entityId,
    challengeId: tombstone.challengeId,
    systemId: tombstone.systemId,
    deletedAt: tombstone.deletedAt,
    deletedRevision: tombstone.deletedRevision,
  };

  helpers.request(ctx.store(TOMBSTONES_STORE).add(row), () => {
    onDone(row);
  });
}

export function writeChallengeTombstone(ctx, helpers, challenge, timestamp, onDone) {
  writeTombstone(
    ctx,
    helpers,
    {
      entityType: "challenge",
      entityId: challenge.challengeId,
      challengeId: challenge.challengeId,
      systemId: challenge.systemId,
      deletedAt: timestamp,
      deletedRevision: challenge.revision,
    },
    onDone,
  );
}

export function writeModuleRecordTombstone(ctx, helpers, record, timestamp, onDone) {
  writeTombstone(
    ctx,
    helpers,
    {
      entityType: "module-record",
      entityId: record.recordId,
      challengeId: record.challengeId,
      systemId: record.systemId,
      deletedAt: timestamp,
      deletedRevision: record.revision,
    },
    onDone,
  );
}
