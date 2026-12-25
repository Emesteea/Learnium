import { createContractError, MODULE_ERROR_CODES } from "../../../sdk/index.js";

export function normalizeNoteText(text) {
  return String(text ?? "").trim();
}

export function validateNoteText(text) {
  const value = normalizeNoteText(text);
  if (!value) {
    return {
      ok: false,
      error: "Note text is required.",
    };
  }
  return { ok: true, value };
}

export function createNote(text, { id, createdAt } = {}) {
  const result = validateNoteText(text);
  if (!result.ok) {
    throw createContractError(MODULE_ERROR_CODES.VALIDATION, result.error);
  }

  return {
    id: id || crypto.randomUUID(),
    text: result.value,
    createdAt: createdAt || new Date().toISOString(),
  };
}

export function addNoteToRecord(record, note) {
  return {
    ...record,
    notes: [...record.notes, note],
    updatedAt: new Date().toISOString(),
  };
}

export function removeNoteFromRecord(record, noteId) {
  return {
    ...record,
    notes: record.notes.filter((note) => note.id !== noteId),
    updatedAt: new Date().toISOString(),
  };
}
