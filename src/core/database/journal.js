import {
  CHANGE_JOURNAL_STORE,
  SYNC_META_STORE,
  TOMBSTONES_STORE,
} from "./schema.js";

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

export function writeChallengeTombstone(ctx, helpers, challenge, timestamp, onDone) {
  const tombstone = {
    tombstoneId: crypto.randomUUID(),
    entityType: "challenge",
    entityId: challenge.challengeId,
    challengeId: challenge.challengeId,
    systemId: challenge.systemId,
    deletedAt: timestamp,
    deletedRevision: challenge.revision,
  };

  helpers.request(ctx.store(TOMBSTONES_STORE).add(tombstone), () => {
    onDone(tombstone);
  });
}
