import {
  ANNOTATION_RECORD_KIND,
  IMPORT_RECORD_KIND,
  SESSION_RECORD_KIND,
  activityFromRecord,
  isKindRecord,
  recordFromActivity,
} from "../data/activity-record.js";

/**
 * Sessions, annotations, and import logs persist as extra chessEntries
 * records through platform.storage. They stay on the mounted challenge.
 */
export function createActivityService(storage) {
  async function listKind(challengeId, kind) {
    const records = await storage.listAllRecords(challengeId, { kind });
    return records
      .filter((record) => isKindRecord(record, challengeId, kind))
      .map((record) => activityFromRecord(record));
  }

  async function saveKind(challengeId, kind, activity) {
    const stored = await storage.putRecord(recordFromActivity(challengeId, kind, activity));
    return activityFromRecord(stored);
  }

  return {
    listSessions(challengeId) {
      return listKind(challengeId, SESSION_RECORD_KIND);
    },
    listAnnotations(challengeId, entryId) {
      return listKind(challengeId, ANNOTATION_RECORD_KIND).then((rows) =>
        entryId ? rows.filter((row) => row.entryId === entryId) : rows,
      );
    },
    listImports(challengeId) {
      return listKind(challengeId, IMPORT_RECORD_KIND);
    },
    saveSession(challengeId, session) {
      return saveKind(challengeId, SESSION_RECORD_KIND, session);
    },
    saveAnnotation(challengeId, annotation) {
      return saveKind(challengeId, ANNOTATION_RECORD_KIND, annotation);
    },
    saveImport(challengeId, entry) {
      return saveKind(challengeId, IMPORT_RECORD_KIND, entry);
    },
    async deleteAnnotation(challengeId, annotationId) {
      const existing = await storage.getRecord(annotationId);
      if (!isKindRecord(existing, challengeId, ANNOTATION_RECORD_KIND)) return;
      await storage.deleteRecord(annotationId);
    },
  };
}
