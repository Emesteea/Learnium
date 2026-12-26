import * as XLSX from "xlsx";
import { validateEntryPayload } from "./entries.js";

/**
 * Excel import adapted from Chess Notebook. Parsing stays in memory.
 * Accepted rows are written later through platform.storage.
 */

const SHEETS = {
  item: { name: "Items", titleKeys: ["Item Title", "Title", "Name"] },
  puzzle: { name: "Puzzles", titleKeys: ["Puzzle Name", "Title", "Name"] },
  line: { name: "Lines", titleKeys: ["Line Name", "Title", "Name"] },
  diagram: { name: "Diagrams", titleKeys: ["Diagram Name", "Title", "Name"] },
  game: { name: "Games", titleKeys: ["Title", "Game Name", "Name"] },
  note: { name: "Notes", titleKeys: ["Note Title", "Title", "Name"] },
};

function cell(row, names) {
  const keys = Object.keys(row || {});
  for (const name of names) {
    const key = keys.find((item) => item.trim().toLowerCase() === name.toLowerCase());
    if (key != null && row[key] != null) return String(row[key]).trim();
  }
  return "";
}

function isExampleRow(row) {
  return Object.values(row || {}).some((value) =>
    String(value || "")
      .trim()
      .toLocaleLowerCase()
      .startsWith("example:"),
  );
}

function splitPath(value) {
  return String(value || "")
    .split(">")
    .map((part) => part.trim())
    .filter(Boolean);
}

function keyPath(parts) {
  return parts.map((part) => part.trim().toLocaleLowerCase()).join(" > ");
}

function itemPath(entries, id) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const parts = [];
  let current = byId.get(id);
  while (current) {
    parts.unshift(current.title);
    current = current.parentId ? byId.get(current.parentId) : null;
  }
  return parts;
}

export function downloadImportTemplate() {
  const workbook = XLSX.utils.book_new();
  const sheets = [
    ["Items", ["Parent Path", "Item Title", "Description"], ["", "EXAMPLE: Lesson 1", "Delete this example row before importing."]],
    ["Puzzles", ["Parent Path", "Puzzle Name", "Position FEN", "Solution PGN", "Side to Solve", "Theme", "Difficulty", "Tags", "Hints", "Source"], ["", "EXAMPLE: Fork 1", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", "1. e4 e5", "White", "Fork", "Easy", "", "", ""]],
    ["Lines", ["Parent Path", "Line Name", "PGN", "Side to Train", "Tags", "Source", "Notes"], ["", "EXAMPLE: Italian Game", "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5", "White", "", "", ""]],
    ["Diagrams", ["Parent Path", "Diagram Name", "FEN", "Caption / Notes", "Tags", "Source"], ["", "EXAMPLE: Central pawns", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", "", "", ""]],
    ["Games", ["Parent Path", "PGN", "Title", "Side to Train"], ["", "1. e4 e5 2. Nf3 Nc6 1/2-1/2", "EXAMPLE: Sample Game", "White"]],
    ["Notes", ["Parent Path", "Note Title", "Note Content", "Tags", "Source"], ["", "EXAMPLE: Key idea", "Delete this example row before importing.", "", ""]],
  ];
  for (const [name, headers, sample] of sheets) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([headers, sample]), name);
  }
  XLSX.writeFile(workbook, "learnium-chess-import-template.xlsx");
}

export async function previewWorkbookBytes(bytes, { entries, parentId, selectedType, fileName = "workbook.xlsx" }) {
  const workbook = XLSX.read(bytes, { type: "array", cellDates: false });
  const sheet = SHEETS[selectedType];
  if (!sheet) throw new Error("Choose an import type first.");
  const actualName = workbook.SheetNames.find((name) => name.toLowerCase() === sheet.name.toLowerCase());
  const rows = actualName ? XLSX.utils.sheet_to_json(workbook.Sheets[actualName], { defval: "" }) : [];
  const accepted = [];
  const issues = [];
  const paths = new Map();
  for (const entry of entries.filter((item) => item.type === "item")) {
    paths.set(keyPath(itemPath(entries, entry.id)), entry.id);
  }
  const basePath = parentId ? itemPath(entries, parentId) : [];

  const pending = rows.filter((row) => !isExampleRow(row));
  const createdItems = [];

  function resolveParent(pathText) {
    if (!pathText) return parentId || null;
    const parts = splitPath(pathText);
    const full = [...basePath, ...parts];
    return paths.get(keyPath(full)) || paths.get(keyPath(parts)) || null;
  }

  if (selectedType === "item") {
    let remaining = pending.filter((row) => cell(row, sheet.titleKeys));
    let progress = true;
    while (remaining.length && progress) {
      progress = false;
      const next = [];
      for (const row of remaining) {
        const title = cell(row, sheet.titleKeys);
        const parentText = cell(row, ["Parent Path"]);
        const resolved = parentText ? resolveParent(parentText) : parentId || null;
        if (parentText && !resolved) {
          next.push(row);
          continue;
        }
        const payload = validateEntryPayload("item", {
          title,
          description: cell(row, ["Description"]),
          parentId: resolved,
        });
        const tempId = `import-item-${accepted.length + 1}`;
        accepted.push({ ...payload, tempId });
        createdItems.push({ id: tempId, title, parentId: resolved, type: "item" });
        paths.set(keyPath([...basePath, ...splitPath(parentText), title]), tempId);
        progress = true;
      }
      remaining = next;
    }
    remaining.forEach((row) =>
      issues.push({
        title: cell(row, sheet.titleKeys),
        message: "Parent path could not be resolved.",
      }),
    );
    return { accepted, issues, fileName };
  }

  pending.forEach((row, index) => {
    const title = cell(row, sheet.titleKeys);
    if (!title && selectedType !== "game") return;
    try {
      const parentText = cell(row, ["Parent Path"]);
      const resolved = parentText ? resolveParent(parentText) : parentId || null;
      if (parentText && !resolved) throw new Error("Parent path could not be resolved.");
      const payload = validateEntryPayload(selectedType, {
        title,
        parentId: resolved,
        fen: cell(row, ["Position FEN", "FEN"]),
        solutionPgn: cell(row, ["Solution PGN", "PGN"]),
        solveSide: cell(row, ["Side to Solve"]).toLowerCase(),
        theme: cell(row, ["Theme"]),
        difficulty: cell(row, ["Difficulty"]),
        tags: cell(row, ["Tags"]),
        hints: cell(row, ["Hints"]),
        source: cell(row, ["Source"]),
        pgn: cell(row, ["PGN", "Game PGN"]),
        trainSide: cell(row, ["Side to Train"]).toLowerCase() || "white",
        notes: cell(row, ["Notes"]),
        caption: cell(row, ["Caption / Notes", "Caption", "Notes"]),
        content: cell(row, ["Note Content", "Content", "Description"]),
      });
      accepted.push(payload);
    } catch (error) {
      issues.push({
        row: index + 2,
        title: title || "(untitled)",
        message: error.message,
      });
    }
  });

  return { accepted, issues, fileName };
}

export async function previewWorkbook(file, options) {
  const bytes = await file.arrayBuffer();
  return previewWorkbookBytes(bytes, { ...options, fileName: file.name });
}

export async function applyImportedRows(entriesService, challengeId, accepted) {
  const idMap = new Map();
  const created = [];
  for (const row of accepted) {
    const { tempId, ...payload } = row;
    let parentId = payload.parentId || null;
    if (parentId && idMap.has(parentId)) parentId = idMap.get(parentId);
    const entry = await entriesService.createEntry(challengeId, payload.type, {
      ...payload,
      parentId,
    });
    if (tempId) idMap.set(tempId, entry.id);
    created.push(entry);
  }
  return created;
}
