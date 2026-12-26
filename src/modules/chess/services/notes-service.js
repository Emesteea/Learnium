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
 * Notes persist through the Chess storage port, which uses only
 * platform.storage. Existing Learnium chess-notes documents stay readable.
 */
export function createNotesService(storage) {
  async function readRecord(challengeId) {
    const stored = await storage.get(challengeId);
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
      await storage.put(next);
      return next.notes;
    },

    async deleteNote(challengeId, noteId) {
      const record = await readRecord(challengeId);
      const next = removeNoteFromRecord(record, noteId);
      await storage.put(next);
      return next.notes;
    },
  };
}
