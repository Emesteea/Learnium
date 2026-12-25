import {
  createEmptyNoteRecord,
  isNoteRecord,
} from "../data/note-record.js";
import {
  addNoteToRecord,
  createNote,
  removeNoteFromRecord,
} from "../domain/notes.js";

/**
 * Module storage access goes only through the approved platform.storage
 * service. This service never opens IndexedDB or imports Core.
 */
export function createNotesService(platform) {
  async function readRecord(challengeId) {
    const stored = await platform.storage.get(challengeId);
    if (isNoteRecord(stored, challengeId)) {
      return {
        ...stored,
        notes: stored.notes.map((note) => ({ ...note })),
      };
    }
    return createEmptyNoteRecord(challengeId);
  }

  return {
    async listNotes(challengeId) {
      const record = await readRecord(challengeId);
      return record.notes;
    },

    async addNote(challengeId, text) {
      const record = await readRecord(challengeId);
      const next = addNoteToRecord(record, createNote(text));
      await platform.storage.put(next);
      return next.notes;
    },

    async deleteNote(challengeId, noteId) {
      const record = await readRecord(challengeId);
      const next = removeNoteFromRecord(record, noteId);
      await platform.storage.put(next);
      return next.notes;
    },
  };
}
