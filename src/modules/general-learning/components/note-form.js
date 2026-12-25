import { escapeHtml } from "../../../sdk/index.js";

export function renderNoteForm({ error = "" } = {}) {
  const errorMarkup = error
    ? `<p class="starter-error" role="alert">${escapeHtml(error)}</p>`
    : "";

  return `
    <form class="starter-note-form" data-starter-form>
      <label>
        Note
        <input name="note" type="text" autocomplete="off" />
      </label>
      ${errorMarkup}
      <button type="submit">Add note</button>
    </form>
  `;
}
