import { escapeHtml } from "../../../sdk/index.js";
import { readEntryForm } from "../components/entry-form.js";
import { renderNoteForm } from "../components/note-form.js";
import { renderNoteList } from "../components/note-list.js";
import { renderSyllabus } from "../components/syllabus.js";
import {
  applyImportedRows,
  downloadImportTemplate,
  previewWorkbook,
} from "../domain/importer.js";
import {
  buildChallengeExport,
  downloadChallengeExport,
} from "../domain/export-challenge.js";
import { validateNoteText } from "../domain/notes.js";
import { createActivityController, renderActivityShell } from "./activity.page.js";

export function createWorkspacePage({
  root,
  challenge,
  platform,
  notesService,
  entriesService,
  activityService,
}) {
  let currentNotes = [];
  let currentEntries = [];
  let currentSessions = [];
  let currentAnnotations = [];
  let currentImports = [];
  let formError = "";
  let parentId = null;
  let sortMode = "manual";
  let entryFormType = "";
  let entryFormEntry = null;
  let entryFormError = "";
  let pendingDeleteId = "";
  let importType = "";
  let importPreview = null;
  let importError = "";
  let activityEntryId = "";
  let activityMode = "";
  let activityStatus = "";
  let bound = false;

  const activityController = createActivityController({
    root,
    challenge,
    platform,
    activityService,
    getState() {
      return {
        entry: currentEntries.find((item) => item.id === activityEntryId) || null,
        mode: activityMode,
        annotations: currentAnnotations,
      };
    },
    setStatus(text) {
      activityStatus = text;
      const node =
        typeof root.querySelector === "function"
          ? root.querySelector("[data-activity-status]")
          : null;
      if (node) node.textContent = text;
    },
    refreshActivity,
  });

  function headerMarkup() {
    const description = challenge.description
      ? `<p class="chess-description">${escapeHtml(challenge.description)}</p>`
      : "";
    return `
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
    `;
  }

  function render() {
    const activityEntry = activityEntryId
      ? currentEntries.find((item) => item.id === activityEntryId)
      : null;

    if (activityEntry) {
      root.innerHTML = `
        <section class="chess-workspace" data-chess-workspace>
          ${headerMarkup()}
          ${renderActivityShell({
            entry: activityEntry,
            mode: activityMode,
            status: activityStatus,
            comments: activityController.commentsFor(activityEntry),
            annotations: currentAnnotations,
            sessions: currentSessions,
          })}
        </section>
      `;
      return;
    }

    root.innerHTML = `
      <section class="chess-workspace" data-chess-workspace>
        ${headerMarkup()}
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
          importType,
          importPreview,
          importError,
        })}
      </section>
    `;
  }

  async function loadActivityRecords() {
    currentSessions = await activityService.listSessions(challenge.challengeId);
    currentImports = await activityService.listImports(challenge.challengeId);
    currentAnnotations = activityEntryId
      ? await activityService.listAnnotations(challenge.challengeId, activityEntryId)
      : [];
  }

  async function refresh() {
    currentNotes = await notesService.listNotes(challenge.challengeId);
    currentEntries = await entriesService.listEntries(challenge.challengeId);
    if (activityEntryId && !currentEntries.some((item) => item.id === activityEntryId)) {
      activityEntryId = "";
      activityMode = "";
    }
    await loadActivityRecords();
    render();
    const activityEntry = currentEntries.find((item) => item.id === activityEntryId);
    if (activityEntry) {
      await activityController.start(activityEntry, activityMode);
    }
  }

  async function refreshActivity() {
    await loadActivityRecords();
    render();
    const activityEntry = currentEntries.find((item) => item.id === activityEntryId);
    if (activityEntry) {
      await activityController.start(activityEntry, activityMode);
    }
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

    if (form?.dataset?.commentForm !== undefined) {
      event.preventDefault?.();
      const text = String(form.elements?.comment?.value ?? "").trim();
      if (!text || !activityEntryId) return;
      await activityService.saveAnnotation(challenge.challengeId, {
        entryId: activityEntryId,
        kind: "comment",
        text,
      });
      platform.notify("Comment saved.");
      await refreshActivity();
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

    if (button.dataset?.activityBack !== undefined) {
      activityController.destroy();
      activityEntryId = "";
      activityMode = "";
      activityStatus = "";
      await refresh();
      return;
    }

    if (button.dataset?.openActivity) {
      activityEntryId = button.dataset.openActivity;
      activityMode = button.dataset.activityMode || "analyse";
      activityStatus = "";
      await refresh();
      return;
    }

    if (button.dataset?.activityMode && activityEntryId) {
      activityMode = button.dataset.activityMode;
      activityStatus = "";
      await refresh();
      return;
    }

    if (button.dataset?.analysePrev !== undefined) {
      await activityController.step(-1);
      return;
    }

    if (button.dataset?.analyseNext !== undefined) {
      await activityController.step(1);
      return;
    }

    if (button.dataset?.downloadTemplate !== undefined) {
      downloadImportTemplate();
      return;
    }

    if (button.dataset?.confirmImport !== undefined) {
      if (!importPreview?.accepted?.length) return;
      const created = await applyImportedRows(
        entriesService,
        challenge.challengeId,
        importPreview.accepted,
      );
      await activityService.saveImport(challenge.challengeId, {
        fileName: importPreview.fileName,
        type: importType,
        acceptedCount: created.length,
        skippedCount: importPreview.issues.length,
        createdAt: new Date().toISOString(),
      });
      importPreview = null;
      importError = "";
      platform.notify("Import saved.");
      await refresh();
      return;
    }

    if (button.dataset?.cancelImport !== undefined) {
      importPreview = null;
      importError = "";
      render();
      return;
    }

    if (button.dataset?.exportChallenge !== undefined) {
      const payload = buildChallengeExport({
        challenge,
        notes: currentNotes,
        entries: currentEntries,
        sessions: currentSessions,
        annotations: await activityService.listAnnotations(challenge.challengeId),
        imports: currentImports,
      });
      downloadChallengeExport(payload);
      platform.notify("Challenge export downloaded.");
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

  async function onChange(event) {
    const target = event.target;
    if (!target?.dataset) return;

    if (target.dataset.sortMode !== undefined) {
      sortMode = target.value || "manual";
      render();
      return;
    }

    if (target.dataset.importType !== undefined) {
      importType = target.value || "";
      importPreview = null;
      importError = "";
      render();
      return;
    }

    if (target.dataset.importFile !== undefined) {
      const file = target.files?.[0];
      if (!file) return;
      try {
        if (!importType) throw new Error("Choose an import type first.");
        importPreview = await previewWorkbook(file, {
          entries: currentEntries,
          parentId,
          selectedType: importType,
        });
        importError = "";
      } catch (error) {
        importPreview = null;
        importError = error.message || "The workbook could not be read.";
      }
      render();
    }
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
      activityController.destroy();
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
