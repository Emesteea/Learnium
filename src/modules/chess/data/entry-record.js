/**
 * Chess syllabus records live in chessEntries with an independent recordId.
 * Compatibility chess-notes documents stay keyed by challengeId.
 */
export const ENTRY_RECORD_KIND = "chess-entry";

export function isEntryRecord(record, challengeId) {
  return Boolean(
    record &&
      record.challengeId === challengeId &&
      record.kind === ENTRY_RECORD_KIND &&
      record.data &&
      typeof record.data === "object",
  );
}

export function entryFromRecord(record) {
  return {
    id: record.recordId,
    revision: record.revision,
    challengeId: record.challengeId,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...record.data,
  };
}

export function recordFromEntry(challengeId, entry) {
  const { id, revision, challengeId: _challengeId, createdAt, updatedAt, ...data } =
    entry;
  const record = {
    challengeId,
    kind: ENTRY_RECORD_KIND,
    data,
  };
  if (id) record.recordId = id;
  if (revision !== undefined && revision !== null) record.revision = revision;
  return record;
}
