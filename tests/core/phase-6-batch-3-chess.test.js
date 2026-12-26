import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import * as XLSX from "xlsx";
import {
  createInMemoryModulePlatform,
  resetModulePlatformStores,
} from "../../src/core/modules/platform-services.js";
import { createModule } from "../../src/modules/chess/index.js";
import { manifest } from "../../src/modules/chess/manifest.js";
import { commentsFromPgn } from "../../src/modules/chess/chess/pgn.js";
import { buildChallengeExport } from "../../src/modules/chess/domain/export-challenge.js";
import {
  applyImportedRows,
  previewWorkbookBytes,
} from "../../src/modules/chess/domain/importer.js";
import {
  createTrainingSession,
  expectedMovesFor,
  movesMatch,
} from "../../src/modules/chess/domain/training.js";
import { createActivityService } from "../../src/modules/chess/services/activity-service.js";
import { createEntriesService } from "../../src/modules/chess/services/entries-service.js";
import { createNotesService } from "../../src/modules/chess/services/notes-service.js";
import { createChessStoragePort } from "../../src/modules/chess/services/storage-port.js";
import { createFakeRoot, getRepoRoot } from "../helpers/install-template.js";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

async function collectJs(dir, files = []) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectJs(fullPath, files);
    } else if (entry.name.endsWith(".js")) {
      files.push(fullPath);
    }
  }
  return files;
}

function chessChallenge(overrides = {}) {
  return {
    challengeId: "challenge-chess-1",
    systemId: "chess",
    title: "Italian Game",
    status: "active",
    ...overrides,
  };
}

function puzzleWorkbookBytes() {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet([
      {
        "Parent Path": "",
        "Puzzle Name": "Imported fork",
        "Position FEN": START_FEN,
        "Solution PGN": "e4 e5",
        "Side to Solve": "White",
        Theme: "Fork",
      },
      {
        "Parent Path": "",
        "Puzzle Name": "EXAMPLE: skip me",
        "Position FEN": START_FEN,
        "Solution PGN": "e4",
        "Side to Solve": "White",
      },
    ]),
    "Puzzles",
  );
  return XLSX.write(workbook, { type: "array", bookType: "xlsx" });
}

describe("Phase 6 Batch 3 Chess workflows", () => {
  it("bumps the Chess module release and keeps schema version 1", () => {
    assert.equal(manifest.version, "1.3.0");
    assert.equal(manifest.schemaVersion, 1);
  });

  it("builds training sessions and PGN comments without storage", () => {
    const puzzle = {
      id: "p1",
      type: "puzzle",
      fen: START_FEN,
      solutionPgn: "e4 e5",
      solveSide: "white",
    };
    const moves = expectedMovesFor(puzzle);
    assert.equal(moves.length, 2);
    assert.equal(movesMatch(moves[0], { from: "e2", to: "e4", promotion: null }), true);
    const session = createTrainingSession(puzzle, "challenge-chess-1", "white");
    assert.equal(session.expectedUserMoves, 1);
    assert.equal(session.status, "in-progress");
    assert.deepEqual(commentsFromPgn("1. e4 {King pawn} e5"), [
      { moveIndex: 0, text: "King pawn" },
    ]);
  });

  it("stores sessions, annotations, and imports on the mounted challenge only", async () => {
    resetModulePlatformStores();
    const platform = createInMemoryModulePlatform("chess", {
      notify() {},
      log() {},
    });
    const storage = createChessStoragePort(platform);
    const entries = createEntriesService(storage);
    const activity = createActivityService(storage);
    const notes = createNotesService(storage);

    await notes.addNote("challenge-chess-1", "Keep this compatibility note");
    const puzzle = await entries.createEntry("challenge-chess-1", "puzzle", {
      title: "Fork puzzle",
      fen: START_FEN,
      solutionPgn: "e4 e5",
      solveSide: "white",
    });
    await activity.saveSession("challenge-chess-1", {
      entryId: puzzle.id,
      status: "completed",
      accuracy: 100,
    });
    await activity.saveAnnotation("challenge-chess-1", {
      entryId: puzzle.id,
      kind: "comment",
      text: "Develop with tempo",
    });
    await activity.saveImport("challenge-chess-1", {
      fileName: "puzzles.xlsx",
      acceptedCount: 1,
    });
    await activity.saveSession("challenge-chess-2", {
      entryId: "other",
      status: "completed",
      accuracy: 50,
    });

    assert.equal((await activity.listSessions("challenge-chess-1")).length, 1);
    assert.equal((await activity.listSessions("challenge-chess-2")).length, 1);
    assert.equal(
      (await activity.listAnnotations("challenge-chess-1", puzzle.id))[0].text,
      "Develop with tempo",
    );
    assert.equal((await activity.listImports("challenge-chess-1")).length, 1);
    assert.equal(
      (await notes.listNotes("challenge-chess-1"))[0].text,
      "Keep this compatibility note",
    );
  });

  it("previews a user workbook and writes accepted rows through platform storage", async () => {
    resetModulePlatformStores();
    const platform = createInMemoryModulePlatform("chess", {
      notify() {},
      log() {},
    });
    const storage = createChessStoragePort(platform);
    const entries = createEntriesService(storage);
    const preview = await previewWorkbookBytes(puzzleWorkbookBytes(), {
      entries: [],
      parentId: null,
      selectedType: "puzzle",
      fileName: "puzzles.xlsx",
    });
    assert.equal(preview.accepted.length, 1);
    assert.equal(preview.accepted[0].title, "Imported fork");
    const created = await applyImportedRows(entries, "challenge-chess-1", preview.accepted);
    assert.equal(created.length, 1);
    assert.equal((await entries.listEntries("challenge-chess-1"))[0].title, "Imported fork");
    assert.equal((await entries.listEntries("challenge-chess-2")).length, 0);
  });

  it("builds an export-only challenge payload without restore fields", () => {
    const payload = buildChallengeExport({
      challenge: chessChallenge(),
      notes: [{ id: "n1", text: "Note" }],
      entries: [{ id: "e1", type: "puzzle", title: "Fork" }],
      sessions: [],
      annotations: [],
      imports: [],
    });
    assert.equal(payload.format, "learnium-chess-challenge-export");
    assert.equal(payload.challengeId, "challenge-chess-1");
    assert.equal(payload.entries[0].title, "Fork");
    assert.equal("replaceAllData" in payload, false);
  });

  it("mounts board, import, and export controls without converting notes", async () => {
    resetModulePlatformStores();
    const root = createFakeRoot();
    const platform = createInMemoryModulePlatform("chess", {
      notify() {},
      log() {},
    });
    await platform.storage.put({
      challengeId: "challenge-chess-1",
      kind: "chess-notes",
      notes: [
        {
          id: "n1",
          text: "Preserved note",
          createdAt: "2026-12-26T00:00:00.000Z",
        },
      ],
    });

    const instance = createModule(platform);
    await instance.mount({ root, challenge: chessChallenge() });
    assert.match(root.innerHTML, /Preserved note/);
    assert.match(root.innerHTML, /Download import template/);
    assert.match(root.innerHTML, /Export challenge data/);
    assert.match(root.innerHTML, /Chess Notebook restore and replace-all backup stay out/);
    assert.equal(root.listenerCount(), 3);
    await instance.unmount();
  });

  it("keeps Chess module source free of IndexedDB, Drive, restore, and copied storage files", async () => {
    const repoRoot = getRepoRoot();
    const files = await collectJs(path.join(repoRoot, "src", "modules", "chess"));
    for (const file of files) {
      const source = await readFile(file, "utf8");
      assert.equal(source.includes("indexedDB.open"), false, file);
      assert.equal(source.includes("learnium-local"), false, file);
      assert.equal(source.includes("chess-notebook-local"), false, file);
      assert.equal(source.includes("googleapis.com"), false, file);
      assert.equal(source.includes("replaceAllData"), false, file);
      assert.equal(/from\s+["'][^"']*db\.js["']/.test(source), false, file);
      assert.equal(/from\s+["'][^"']*backup\.js["']/.test(source), false, file);
    }
  });
});
