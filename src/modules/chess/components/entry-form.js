import { escapeHtml } from "../../../sdk/index.js";
import { DEFAULT_POSITION } from "../chess/pgn.js";
import { typeLabel } from "../domain/types.js";

function field(label, name, value = "", options = {}) {
  const required = options.required ? " required" : "";
  const placeholder = options.placeholder
    ? ` placeholder="${escapeHtml(options.placeholder)}"`
    : "";
  const type = options.type || "text";
  return `
    <label>
      ${escapeHtml(label)}
      <input name="${escapeHtml(name)}" type="${escapeHtml(type)}" value="${escapeHtml(value)}"${required}${placeholder} />
    </label>
  `;
}

function area(label, name, value = "", options = {}) {
  const required = options.required ? " required" : "";
  const placeholder = options.placeholder
    ? ` placeholder="${escapeHtml(options.placeholder)}"`
    : "";
  const rows = options.rows || 3;
  return `
    <label class="chess-full">
      ${escapeHtml(label)}
      <textarea name="${escapeHtml(name)}" rows="${rows}"${required}${placeholder}>${escapeHtml(value)}</textarea>
    </label>
  `;
}

function select(label, name, value, choices) {
  const options = choices
    .map(
      ([id, text]) =>
        `<option value="${escapeHtml(id)}"${id === value ? " selected" : ""}>${escapeHtml(text)}</option>`,
    )
    .join("");
  return `
    <label>
      ${escapeHtml(label)}
      <select name="${escapeHtml(name)}">${options}</select>
    </label>
  `;
}

export function renderEntryForm({ type, entry = {}, error = "" } = {}) {
  const title = entry.title || "";
  let fields = "";

  if (type === "item") {
    fields += field("Title", "title", title, {
      required: true,
      placeholder: "For example, Lesson 1",
    });
    fields += area("Description", "description", entry.description || "", { rows: 2 });
  }

  if (type === "puzzle") {
    fields += field("Puzzle name", "title", title, { required: true });
    fields += area("Starting position FEN", "fen", entry.fen || "", {
      required: true,
      rows: 2,
      placeholder: DEFAULT_POSITION,
    });
    fields += area("Solution PGN", "solutionPgn", entry.solutionPgn || "", {
      required: true,
      rows: 4,
    });
    fields += select("Side to solve", "solveSide", entry.solveSide || "white", [
      ["white", "White"],
      ["black", "Black"],
    ]);
    fields += field("Theme / motif", "theme", entry.theme || "");
    fields += field("Difficulty", "difficulty", entry.difficulty || "");
    fields += field("Tags", "tags", (entry.tags || []).join(", "));
    fields += area("Hint", "hints", entry.hints || "", { rows: 2 });
    fields += field("Source", "source", entry.source || "");
  }

  if (type === "line") {
    fields += field("Line name", "title", title, { required: true });
    fields += area("PGN from the standard starting position", "pgn", entry.pgn || "", {
      required: true,
      rows: 6,
    });
    fields += select("Side to train", "trainSide", entry.trainSide || "white", [
      ["white", "White"],
      ["black", "Black"],
    ]);
    fields += field("Tags", "tags", (entry.tags || []).join(", "));
    fields += field("Source", "source", entry.source || "");
    fields += area("Line notes", "notes", entry.notes || "", { rows: 2 });
  }

  if (type === "diagram") {
    fields += field("Diagram name", "title", title, { required: true });
    fields += area("Position FEN", "fen", entry.fen || "", {
      required: true,
      rows: 2,
      placeholder: DEFAULT_POSITION,
    });
    fields += area("Caption", "caption", entry.caption || "", { rows: 3 });
    fields += field("Tags", "tags", (entry.tags || []).join(", "));
    fields += field("Source", "source", entry.source || "");
  }

  if (type === "game") {
    fields += field("Game title (optional)", "title", title);
    fields += area("Full-game PGN", "pgn", entry.pgn || "", { required: true, rows: 8 });
    fields += select("Side to train", "trainSide", entry.trainSide || "white", [
      ["white", "White"],
      ["black", "Black"],
    ]);
    fields += `
      <label class="chess-check">
        <input name="showPlayerNames" type="checkbox"${entry.showPlayerNames === false ? "" : " checked"} />
        Show player names
      </label>
    `;
  }

  if (type === "note") {
    fields += field("Note title", "title", title, { required: true });
    fields += area("Note text", "content", entry.content || "", { required: true, rows: 4 });
    fields += field("Tags", "tags", (entry.tags || []).join(", "));
    fields += field("Source", "source", entry.source || "");
  }

  const errorMarkup = error
    ? `<p class="starter-error" role="alert">${escapeHtml(error)}</p>`
    : "";

  return `
    <form class="chess-entry-form" data-entry-form data-entry-type="${escapeHtml(type)}" data-entry-id="${escapeHtml(entry.id || "")}">
      <h3>${entry.id ? "Edit" : "Add"} ${escapeHtml(typeLabel(type))}</h3>
      <div class="chess-form-grid">${fields}</div>
      ${errorMarkup}
      <div class="chess-form-actions">
        <button type="button" data-cancel-form>Cancel</button>
        <button type="submit">${entry.id ? "Save changes" : "Create"}</button>
      </div>
    </form>
  `;
}

export function readEntryForm(form) {
  const data = new FormData(form);
  const value = (name) => String(data.get(name) || "").trim();
  const type = form.dataset.entryType;
  const payload = {
    title: value("title"),
    description: value("description"),
    fen: value("fen"),
    solutionPgn: value("solutionPgn"),
    solveSide: value("solveSide"),
    theme: value("theme"),
    difficulty: value("difficulty"),
    tags: value("tags"),
    hints: value("hints"),
    source: value("source"),
    pgn: value("pgn"),
    trainSide: value("trainSide"),
    notes: value("notes"),
    caption: value("caption"),
    content: value("content"),
    showPlayerNames: data.has("showPlayerNames"),
  };
  return { type, entryId: form.dataset.entryId || "", payload };
}
