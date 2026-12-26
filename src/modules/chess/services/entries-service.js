import {
  ENTRY_RECORD_KIND,
  entryFromRecord,
  isEntryRecord,
  recordFromEntry,
} from "../data/entry-record.js";
import {
  descendantIds,
  validateEntryPayload,
} from "../domain/entries.js";

/**
 * Syllabus entries persist as chess-entry records through platform.storage.
 * Existing chess-notes documents are not converted or deleted here.
 */
export function createEntriesService(storage) {
  async function listEntries(challengeId) {
    const records = await storage.listAllRecords(challengeId, {
      kind: ENTRY_RECORD_KIND,
    });
    return records
      .filter((record) => isEntryRecord(record, challengeId))
      .map((record) => entryFromRecord(record));
  }

  async function nextSortOrder(challengeId, parentId) {
    const entries = await listEntries(challengeId);
    const siblings = entries.filter(
      (entry) => (entry.parentId || null) === (parentId || null),
    );
    return siblings.reduce((max, entry) => Math.max(max, entry.sortOrder ?? 0), 0) + 1;
  }

  return {
    listEntries,

    async createEntry(challengeId, type, payload) {
      const data = validateEntryPayload(type, {
        ...payload,
        sortOrder: payload.sortOrder ?? (await nextSortOrder(challengeId, payload.parentId)),
      });
      const stored = await storage.putRecord(recordFromEntry(challengeId, data));
      return entryFromRecord(stored);
    },

    async updateEntry(challengeId, entryId, payload) {
      const existing = await storage.getRecord(entryId);
      if (!isEntryRecord(existing, challengeId)) {
        throw new Error("This syllabus entry was not found on the mounted challenge.");
      }
      const current = entryFromRecord(existing);
      const data = validateEntryPayload(current.type, {
        ...current,
        ...payload,
        type: current.type,
        parentId: payload.parentId === undefined ? current.parentId : payload.parentId,
        completed:
          payload.completed === undefined ? current.completed : payload.completed,
        sortOrder: payload.sortOrder ?? current.sortOrder,
      });
      const stored = await storage.putRecord(
        recordFromEntry(challengeId, {
          ...data,
          id: current.id,
          revision: current.revision,
        }),
      );
      return entryFromRecord(stored);
    },

    async setCompleted(challengeId, entryId, completed) {
      return this.updateEntry(challengeId, entryId, { completed: Boolean(completed) });
    },

    async deleteEntry(challengeId, entryId) {
      const entries = await listEntries(challengeId);
      const target = entries.find((entry) => entry.id === entryId);
      if (!target) return entries;
      const ids = [entryId, ...descendantIds(entries, entryId)];
      for (const id of ids) {
        await storage.deleteRecord(id);
      }
      return listEntries(challengeId);
    },
  };
}
