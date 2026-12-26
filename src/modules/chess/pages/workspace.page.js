import { escapeHtml } from "../../../sdk/index.js";
import { readEntryForm } from "../components/entry-form.js";
import { renderNoteForm } from "../components/note-form.js";
import { renderNoteList } from "../components/note-list.js";
import { renderSyllabus } from "../components/syllabus.js";
import { validateNoteText } from "../domain/notes.js";

export function createWorkspacePage({
  root,
  challenge,
  platform,
  notesService,
  entriesService,
}) {
  let currentNotes = [];
  let currentEntries = [];
  let formError = "";
  let parentId = null;
  let sortMode = "manual";
  let entryFormType = "";
  let entryFormEntry = null;
  let entryFormError = "";
  let pendingDeleteId = "";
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
        ${renderSyllabus({
          challenge,
          entries: currentEntries,
          parentId,
          sortMode,
          formType: entryFormType,
          formEntry: entryFormEntry,
          formError: entryFormError,
          pendingDeleteId,
        })}
      </section>
    `;
  }

  async function refresh() {
    currentNotes = await notesService.listNotes(challenge.challengeId);
    currentEntries = await entriesService.listEntries(challenge.challengeId);
    render();
  }

  async function onSubmit(event) {
    const form = event.target;
    if (form?.dataset?.starterForm !== undefined) {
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
      return;
    }

    if (form?.dataset?.entryForm === undefined) return;
    event.preventDefault?.();
    const { type, entryId, payload } = readEntryForm(form);
    try {
      if (entryId) {
        await entriesService.updateEntry(challenge.challengeId, entryId, payload);
        platform.notify("Syllabus entry saved.");
      } else {
        await entriesService.createEntry(challenge.challengeId, type, {
          ...payload,
          parentId,
        });
        platform.notify("Syllabus entry created.");
      }
      entryFormType = "";
      entryFormEntry = null;
      entryFormError = "";
      await refresh();
    } catch (error) {
      entryFormError = error.message || "Please review the fields and try again.";
      render();
    }
  }

  async function onClick(event) {
    const button = event.target?.closest?.("button") || event.target;
    if (!button) return;

    const noteId = button.dataset?.noteId;
    if (noteId) {
      currentNotes = await notesService.deleteNote(challenge.challengeId, noteId);
      render();
      return;
    }

    if (button.dataset?.addType) {
      entryFormType = button.dataset.addType;
      entryFormEntry = null;
      entryFormError = "";
      pendingDeleteId = "";
      render();
      return;
    }

    if (button.dataset?.cancelForm !== undefined) {
      entryFormType = "";
      entryFormEntry = null;
      entryFormError = "";
      render();
      return;
    }

    if (button.dataset?.openItem) {
      parentId = button.dataset.openItem;
      entryFormType = "";
      pendingDeleteId = "";
      render();
      return;
    }

    if (button.dataset?.crumbRoot !== undefined) {
      parentId = null;
      render();
      return;
    }

    if (button.dataset?.crumb) {
      parentId = button.dataset.crumb;
      render();
      return;
    }

    if (button.dataset?.editEntry) {
      const entry = currentEntries.find((item) => item.id === button.dataset.editEntry);
      if (!entry) return;
      entryFormType = entry.type;
      entryFormEntry = entry;
      entryFormError = "";
      pendingDeleteId = "";
      render();
      return;
    }

    if (button.dataset?.toggleEntry) {
      const entry = currentEntries.find((item) => item.id === button.dataset.toggleEntry);
      if (!entry) return;
      await entriesService.setCompleted(
        challenge.challengeId,
        entry.id,
        !entry.completed,
      );
      await refresh();
      return;
    }

    if (button.dataset?.deleteEntry) {
      pendingDeleteId = button.dataset.deleteEntry;
      entryFormType = "";
      render();
      return;
    }

    if (button.dataset?.cancelDelete !== undefined) {
      pendingDeleteId = "";
      render();
      return;
    }

    if (button.dataset?.confirmDelete) {
      await entriesService.deleteEntry(challenge.challengeId, button.dataset.confirmDelete);
      if (parentId === button.dataset.confirmDelete) parentId = null;
      pendingDeleteId = "";
      platform.notify("Syllabus entry deleted.");
      await refresh();
    }
  }

  function onChange(event) {
    const select = event.target;
    if (!select?.dataset || select.dataset.sortMode === undefined) return;
    sortMode = select.value || "manual";
    render();
  }

  return {
    async mount() {
      await refresh();
      if (!bound && typeof root.addEventListener === "function") {
        root.addEventListener("submit", onSubmit);
        root.addEventListener("click", onClick);
        root.addEventListener("change", onChange);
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
        root.removeEventListener("change", onChange);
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
