/**
 * Chess module storage port. All persistence goes through the approved
 * platform.storage service. This module never opens IndexedDB, never
 * imports Learnium Core, and never talks to Google Drive.
 */
export function createChessStoragePort(platform) {
  if (!platform?.storage) {
    throw new Error("Chess storage requires platform.storage.");
  }

  const storage = platform.storage;

  return {
    get(challengeId) {
      return storage.get(challengeId);
    },
    put(record) {
      return storage.put(record);
    },
    delete(challengeId) {
      return storage.delete(challengeId);
    },
    list() {
      return storage.list();
    },
    getRecord(recordId) {
      return storage.getRecord(recordId);
    },
    putRecord(record) {
      return storage.putRecord(record);
    },
    deleteRecord(recordId) {
      return storage.deleteRecord(recordId);
    },
    async listAllRecords(challengeId, { kind } = {}) {
      if (typeof storage.listByChallenge !== "function") {
        throw new Error("Chess syllabus storage requires listByChallenge.");
      }

      const records = [];
      let cursor;
      do {
        const page = await storage.listByChallenge(challengeId, {
          kind,
          cursor,
          limit: 200,
        });
        records.push(...(page?.records || []));
        cursor = page?.nextCursor || null;
      } while (cursor);
      return records;
    },
  };
}
