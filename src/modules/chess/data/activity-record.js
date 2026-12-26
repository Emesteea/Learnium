export const SESSION_RECORD_KIND = "chess-session";
export const ANNOTATION_RECORD_KIND = "chess-annotation";
export const IMPORT_RECORD_KIND = "chess-import";

export function isKindRecord(record, challengeId, kind) {
  return Boolean(
    record &&
      record.challengeId === challengeId &&
      record.kind === kind &&
      record.data &&
      typeof record.data === "object",
  );
}

export function activityFromRecord(record) {
  return {
    id: record.recordId,
    revision: record.revision,
    challengeId: record.challengeId,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...record.data,
  };
}

export function recordFromActivity(challengeId, kind, activity) {
  const { id, revision, challengeId: _challengeId, createdAt, updatedAt, ...data } = activity;
  const record = { challengeId, kind, data };
  if (id) record.recordId = id;
  if (revision !== undefined && revision !== null) record.revision = revision;
  return record;
}
