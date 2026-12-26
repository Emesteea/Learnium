import { escapeHtml } from "../../../sdk/index.js";
import { directChildren, findPath, sortEntries } from "../domain/entries.js";
import { ENTRY_TYPES, typeLabel } from "../domain/types.js";
import { renderEntryForm } from "./entry-form.js";

function preview(entry) {
  if (entry.type === "item") return entry.description || "";
  if (entry.type === "puzzle") return entry.theme || entry.fen || "";
  if (entry.type === "line") return entry.pgn || "";
  if (entry.type === "diagram") return entry.caption || entry.fen || "";
  if (entry.type === "game") return entry.result || entry.pgn || "";
  if (entry.type === "note") return entry.content || "";
  return "";
}

function entryTile(entry, entries, sortMode) {
  const children = entry.type === "item" ? directChildren(entries, entry.id) : [];
  const status =
    entry.type === "item"
      ? `${entry.completed ? "Item complete · " : ""}${children.length} child ${
          children.length === 1 ? "entry" : "entries"
        }`
      : entry.completed
        ? "Complete"
        : "Incomplete";
  const openButton =
    entry.type === "item"
      ? `<button type="button" data-open-item="${escapeHtml(entry.id)}">Open Item</button>`
      : "";
  const activityButtons =
    entry.type === "item"
      ? ""
      : entry.type === "note"
        ? `<button type="button" data-open-activity="${escapeHtml(entry.id)}" data-activity-mode="view">View note</button>`
        : `${
            ["puzzle", "line", "game"].includes(entry.type)
              ? `<button type="button" data-open-activity="${escapeHtml(entry.id)}" data-activity-mode="train">${
                  entry.type === "puzzle" ? "Solve" : "Train"
                }</button>`
              : ""
          }<button type="button" data-open-activity="${escapeHtml(entry.id)}" data-activity-mode="analyse">Analyse</button>`;

  return `
    <article class="chess-entry-tile" data-entry-id="${escapeHtml(entry.id)}">
      <div>
        <p class="chess-entry-type">${escapeHtml(typeLabel(entry.type))}</p>
        <h3>${escapeHtml(entry.title)}</h3>
        ${preview(entry) ? `<p class="chess-entry-preview">${escapeHtml(preview(entry))}</p>` : ""}
        <p class="chess-meta">${escapeHtml(status)}</p>
      </div>
      <div class="chess-entry-actions">
        ${openButton}
        ${activityButtons}
        <button type="button" data-edit-entry="${escapeHtml(entry.id)}">Edit</button>
        <button type="button" data-toggle-entry="${escapeHtml(entry.id)}">${
          entry.completed ? "Reopen" : "Mark complete"
        }</button>
        <button type="button" data-delete-entry="${escapeHtml(entry.id)}">Delete</button>
      </div>
    </article>
  `;
}

export function renderSyllabus({
  challenge,
  entries,
  parentId,
  sortMode,
  formType,
  formEntry,
  formError,
  pendingDeleteId,
  importType,
  importPreview,
  importError,
}) {
  const parent = parentId ? entries.find((entry) => entry.id === parentId) : null;
  const path = findPath(entries, parentId);
  const visible = sortEntries(directChildren(entries, parentId), sortMode);
  const crumbs = `
    <nav class="chess-crumbs" aria-label="Syllabus path">
      <button type="button" data-crumb-root>${escapeHtml(challenge.title)}</button>
      ${path
        .map(
          (entry) =>
            `<span>›</span><button type="button" data-crumb="${escapeHtml(entry.id)}">${escapeHtml(entry.title)}</button>`,
        )
        .join("")}
    </nav>
  `;

  const addButtons = ENTRY_TYPES.map(
    (type) =>
      `<button type="button" data-add-type="${escapeHtml(type.id)}">${
        type.id === "note" ? "Add syllabus note" : `Add ${escapeHtml(type.label)}`
      }</button>`,
  ).join("");

  const list = visible.length
    ? visible.map((entry) => entryTile(entry, entries, sortMode)).join("")
    : `<p class="chess-empty">This container can hold Items, Puzzles, Lines, Diagrams, Games, and Notes.</p>`;

  const deleteTarget = pendingDeleteId
    ? entries.find((entry) => entry.id === pendingDeleteId)
    : null;
  const deleteMarkup = deleteTarget
    ? `<div class="chess-confirm" data-delete-confirm>
        <p>Delete ${escapeHtml(deleteTarget.title)}? Nested entries inside an Item are removed with it.</p>
        <button type="button" data-confirm-delete="${escapeHtml(deleteTarget.id)}">Confirm delete</button>
        <button type="button" data-cancel-delete>Cancel</button>
      </div>`
    : "";

  return `
    <section class="chess-syllabus">
      <h2>Syllabus</h2>
      <p class="chess-scope">
        Syllabus records belong to this Learnium challenge. Challenge create,
        complete, and delete stay in Learnium Core.
      </p>
      ${crumbs}
      <div class="chess-toolbar">
        <label>
          Sort
          <select data-sort-mode>
            <option value="manual"${sortMode === "manual" ? " selected" : ""}>Manual order</option>
            <option value="original"${sortMode === "original" ? " selected" : ""}>Original order</option>
            <option value="title-asc"${sortMode === "title-asc" ? " selected" : ""}>A to Z</option>
            <option value="title-desc"${sortMode === "title-desc" ? " selected" : ""}>Z to A</option>
            <option value="modified-newest"${sortMode === "modified-newest" ? " selected" : ""}>Recently modified</option>
            <option value="modified-oldest"${sortMode === "modified-oldest" ? " selected" : ""}>Oldest modified</option>
          </select>
        </label>
        <div class="chess-add-types">${addButtons}</div>
      </div>
      ${parent ? `<p class="chess-meta">Inside Item ${escapeHtml(parent.title)}</p>` : ""}
      <div class="chess-entry-list">${list}</div>
      ${deleteMarkup}
      ${
        formType
          ? renderEntryForm({
              type: formType,
              entry: formEntry || {},
              error: formError,
            })
          : ""
      }
      <section class="chess-import">
        <h3>Import</h3>
        <p class="chess-scope">
          Excel import reads a workbook you choose and writes accepted rows to
          this Learnium challenge through platform storage.
        </p>
        <div class="chess-toolbar">
          <button type="button" data-download-template>Download import template</button>
          <label>
            Import type
            <select data-import-type>
              <option value="">Choose type</option>
              <option value="item"${importType === "item" ? " selected" : ""}>Item</option>
              <option value="puzzle"${importType === "puzzle" ? " selected" : ""}>Puzzle</option>
              <option value="line"${importType === "line" ? " selected" : ""}>Line</option>
              <option value="diagram"${importType === "diagram" ? " selected" : ""}>Diagram</option>
              <option value="game"${importType === "game" ? " selected" : ""}>Game</option>
              <option value="note"${importType === "note" ? " selected" : ""}>Note</option>
            </select>
          </label>
          <label>
            Workbook
            <input data-import-file type="file" accept=".xlsx,.xls" />
          </label>
        </div>
        ${importError ? `<p class="starter-error" role="alert">${escapeHtml(importError)}</p>` : ""}
        ${
          importPreview
            ? `<div class="chess-import-preview" data-import-preview>
                <p>${escapeHtml(importPreview.fileName)}: ${importPreview.accepted.length} accepted, ${importPreview.issues.length} skipped.</p>
                ${
                  importPreview.issues.length
                    ? `<ul>${importPreview.issues
                        .map((issue) => `<li>${escapeHtml(issue.title)}: ${escapeHtml(issue.message)}</li>`)
                        .join("")}</ul>`
                    : ""
                }
                <button type="button" data-confirm-import ${importPreview.accepted.length ? "" : "disabled"}>Import accepted rows</button>
                <button type="button" data-cancel-import>Cancel import</button>
              </div>`
            : ""
        }
      </section>
      <section class="chess-export">
        <h3>Challenge export</h3>
        <p class="chess-scope">
          Export downloads this challenge's Learnium chess records as JSON.
          Restore, folder backup, and Chess Notebook replace-all restore are
          not available here.
        </p>
        <button type="button" data-export-challenge>Export challenge data</button>
      </section>
      <p class="chess-limitation">
        Standalone Chess Notebook browser data is not imported. This module does
        not open a separate Chess database or convert those records.
      </p>
      <p class="chess-limitation">
        Chess Notebook restore and replace-all backup stay out of this module.
        Excel import is limited to a user-selected workbook.
      </p>
    </section>
  `;
}
