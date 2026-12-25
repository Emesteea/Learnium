import { escapeHtml } from "../../../sdk/index.js";

export function renderNoteList(notes) {
  if (!notes.length) {
    return `<p class="starter-empty">No notes for this challenge yet.</p>`;
  }

  const items = notes
    .map(
      (note) => `
        <li>
          <span>${escapeHtml(note.text)}</span>
          <button type="button" data-note-id="${escapeHtml(note.id)}">Delete</button>
        </li>
      `,
    )
    .join("");

  return `<ul class="starter-note-list">${items}</ul>`;
}
