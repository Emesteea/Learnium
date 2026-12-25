/**
 * Starter module records are owned by this module and keyed by challengeId.
 * Core challenge records stay outside this definition.
 */
export const NOTE_RECORD_KIND = "general-learning-notes";

export function createEmptyNoteRecord(challengeId) {
  return {
    challengeId,
    kind: NOTE_RECORD_KIND,
    notes: [],
    updatedAt: new Date().toISOString(),
  };
}

export function isNoteRecord(record, challengeId) {
  return Boolean(
    record &&
      record.challengeId === challengeId &&
      record.kind === NOTE_RECORD_KIND &&
      Array.isArray(record.notes),
  );
}
