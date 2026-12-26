import { createContractError, MODULE_ERROR_CODES } from "../../../sdk/index.js";
import {
  DEFAULT_POSITION,
  parseHeaders,
  parseLine,
  positionForPgn,
  validateFen,
} from "../chess/pgn.js";
import { isEntryType } from "./types.js";

function requiredTitle(title, label) {
  const value = String(title ?? "").trim();
  if (!value) {
    throw createContractError(MODULE_ERROR_CODES.VALIDATION, `${label} is required.`);
  }
  return value;
}

function splitTags(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  return String(value ?? "")
    .split(/[;,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function sortEntries(entries, mode = "manual") {
  const copy = [...entries];
  const byTitle = (left, right) =>
    String(left.title || "").localeCompare(String(right.title || ""), undefined, {
      numeric: true,
      sensitivity: "base",
    });

  if (mode === "title-asc") return copy.sort(byTitle);
  if (mode === "title-desc") return copy.sort((left, right) => byTitle(right, left));
  if (mode === "modified-newest") {
    return copy.sort((left, right) =>
      String(right.updatedAt || "").localeCompare(String(left.updatedAt || "")),
    );
  }
  if (mode === "modified-oldest") {
    return copy.sort((left, right) =>
      String(left.updatedAt || "").localeCompare(String(right.updatedAt || "")),
    );
  }
  if (mode === "original") {
    return copy.sort((left, right) => {
      const created =
        (Date.parse(left.createdAt || "") || 0) -
        (Date.parse(right.createdAt || "") || 0);
      return created || (left.sortOrder ?? 0) - (right.sortOrder ?? 0) || byTitle(left, right);
    });
  }
  return copy.sort(
    (left, right) =>
      (left.sortOrder ?? 0) - (right.sortOrder ?? 0) || byTitle(left, right),
  );
}

export function directChildren(entries, parentId) {
  const parent = parentId || null;
  return entries.filter((entry) => (entry.parentId || null) === parent);
}

export function descendantIds(entries, entryId) {
  const ids = [];
  const queue = [entryId];
  while (queue.length) {
    const current = queue.shift();
    for (const child of entries.filter((entry) => entry.parentId === current)) {
      ids.push(child.id);
      if (child.type === "item") queue.push(child.id);
    }
  }
  return ids;
}

export function findPath(entries, parentId) {
  const path = [];
  let current = parentId ? entries.find((entry) => entry.id === parentId) : null;
  while (current) {
    path.unshift(current);
    current = current.parentId
      ? entries.find((entry) => entry.id === current.parentId)
      : null;
  }
  return path;
}

export function validateEntryPayload(type, payload = {}) {
  if (!isEntryType(type)) {
    throw createContractError(MODULE_ERROR_CODES.VALIDATION, "Unknown syllabus type.");
  }

  const tags = splitTags(payload.tags);
  const base = {
    type,
    parentId: payload.parentId || null,
    completed: Boolean(payload.completed),
    sortOrder: Number.isFinite(payload.sortOrder) ? payload.sortOrder : 0,
  };

  if (type === "item") {
    return {
      ...base,
      title: requiredTitle(payload.title, "Title"),
      description: String(payload.description ?? "").trim(),
    };
  }

  if (type === "puzzle") {
    const fen = validateFen(String(payload.fen ?? "").trim());
    if (!fen.ok) {
      throw createContractError(
        MODULE_ERROR_CODES.VALIDATION,
        `FEN is invalid: ${fen.error}`,
      );
    }
    const solutionPgn = String(payload.solutionPgn ?? "").trim();
    const moves = parseLine(solutionPgn, fen.fen);
    const solveSide = String(payload.solveSide ?? "").toLowerCase() || fen.turn;
    if (solveSide !== fen.turn) {
      throw createContractError(
        MODULE_ERROR_CODES.VALIDATION,
        `The FEN says ${fen.turn} is to move. Change the FEN or select ${fen.turn}.`,
      );
    }
    return {
      ...base,
      title: requiredTitle(payload.title, "Puzzle name"),
      fen: fen.fen,
      solutionPgn,
      solveSide,
      theme: String(payload.theme ?? "").trim(),
      difficulty: String(payload.difficulty ?? "").trim(),
      tags,
      hints: String(payload.hints ?? "").trim(),
      source: String(payload.source ?? "").trim(),
      moveCount: moves.length,
    };
  }

  if (type === "line") {
    const pgn = String(payload.pgn ?? "").trim();
    const moves = parseLine(pgn, DEFAULT_POSITION);
    return {
      ...base,
      title: requiredTitle(payload.title, "Line name"),
      pgn,
      trainSide: String(payload.trainSide ?? "white").toLowerCase() === "black" ? "black" : "white",
      tags,
      source: String(payload.source ?? "").trim(),
      notes: String(payload.notes ?? "").trim(),
      moveCount: moves.length,
    };
  }

  if (type === "diagram") {
    const fen = validateFen(String(payload.fen ?? "").trim());
    if (!fen.ok) {
      throw createContractError(
        MODULE_ERROR_CODES.VALIDATION,
        `FEN is invalid: ${fen.error}`,
      );
    }
    return {
      ...base,
      title: requiredTitle(payload.title, "Diagram name"),
      fen: fen.fen,
      caption: String(payload.caption ?? "").trim(),
      tags,
      source: String(payload.source ?? "").trim(),
    };
  }

  if (type === "game") {
    const pgn = String(payload.pgn ?? "").trim();
    const headers = parseHeaders(pgn);
    const startFen = positionForPgn(pgn);
    const moves = parseLine(pgn, startFen);
    const title =
      String(payload.title ?? "").trim() ||
      `${headers.White || "White"} vs ${headers.Black || "Black"}`;
    return {
      ...base,
      title,
      pgn,
      startFen,
      whiteName: headers.White || "White",
      blackName: headers.Black || "Black",
      event: headers.Event || "",
      date: headers.Date || "",
      result: headers.Result || "",
      trainSide: String(payload.trainSide ?? "white").toLowerCase() === "black" ? "black" : "white",
      showPlayerNames: payload.showPlayerNames !== false,
      moveCount: moves.length,
    };
  }

  const content = String(payload.content ?? "").trim();
  if (!content) {
    throw createContractError(
      MODULE_ERROR_CODES.VALIDATION,
      "Note text is required.",
    );
  }
  return {
    ...base,
    title: requiredTitle(payload.title, "Note title"),
    content,
    tags,
    source: String(payload.source ?? "").trim(),
  };
}
