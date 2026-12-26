/**
 * Chess module storage port. All persistence goes through the approved
 * platform.storage service. This module never opens IndexedDB, never
 * imports Learnium Core, and never talks to Google Drive.
 */
export function createChessStoragePort(platform) {
  if (!platform?.storage) {
    throw new Error("Chess storage requires platform.storage.");
  }

  return {
    get(challengeId) {
      return platform.storage.get(challengeId);
    },
    put(record) {
      return platform.storage.put(record);
    },
    delete(challengeId) {
      return platform.storage.delete(challengeId);
    },
    list() {
      return platform.storage.list();
    },
  };
}
