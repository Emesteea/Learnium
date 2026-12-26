import { escapeHtml } from "../../../sdk/index.js";
import { renderNoteForm } from "../components/note-form.js";
import { renderNoteList } from "../components/note-list.js";
import { validateNoteText } from "../domain/notes.js";

export function createWorkspacePage({ root, challenge, platform, notesService }) {
  let currentNotes = [];
  let formError = "";
  let bound = false;

  function render() {
    const description = challenge.description
      ? `<p class="chess-description">${escapeHtml(challenge.description)}</p>`
      : "";

    root.innerHTML = `
      <section class="chess-workspace" data-chess-workspace>
        <header>
          <p class="chess-kicker">Chess Notebook</p>
          <h1>${escapeHtml(challenge.title)}</h1>
          <p class="chess-meta">
            Challenge ${escapeHtml(challenge.challengeId)} · ${escapeHtml(challenge.status)}
          </p>
          ${description}
          <p class="chess-scope">
            This workspace belongs to the Learnium challenge. Challenge create,
            complete, and delete stay in Learnium Core.
          </p>
        </header>
        <section class="chess-notes">
          <h2>Notes</h2>
          ${renderNoteForm({ error: formError })}
          ${renderNoteList(currentNotes)}
        </section>
      </section>
    `;
  }

  async function refresh() {
    currentNotes = await notesService.listNotes(challenge.challengeId);
    render();
  }

  async function onSubmit(event) {
    const form = event.target;
    if (!form || form.dataset?.starterForm === undefined) return;
    event.preventDefault?.();

    const text = form.elements?.note?.value ?? "";
    const validation = validateNoteText(text);
    if (!validation.ok) {
      formError = validation.error;
      render();
      return;
    }

    formError = "";
    currentNotes = await notesService.addNote(challenge.challengeId, validation.value);
    platform.notify("Note saved.");
    render();
  }

  async function onClick(event) {
    const button = event.target;
    const noteId = button?.dataset?.noteId;
    if (!noteId) return;
    currentNotes = await notesService.deleteNote(challenge.challengeId, noteId);
    render();
  }

  return {
    async mount() {
      await refresh();
      if (!bound && typeof root.addEventListener === "function") {
        root.addEventListener("submit", onSubmit);
        root.addEventListener("click", onClick);
        bound = true;
      }
      platform.log("info", "Chess Notebook mounted.", {
        challengeId: challenge.challengeId,
      });
    },

    async unmount() {
      if (bound && typeof root.removeEventListener === "function") {
        root.removeEventListener("submit", onSubmit);
        root.removeEventListener("click", onClick);
        bound = false;
      }
      if (typeof root.replaceChildren === "function") {
        root.replaceChildren();
      } else {
        root.innerHTML = "";
      }
    },
  };
}
