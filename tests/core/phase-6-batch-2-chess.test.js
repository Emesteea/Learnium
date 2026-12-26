import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import {
  createInMemoryModulePlatform,
  resetModulePlatformStores,
} from "../../src/core/modules/platform-services.js";
import { createModule } from "../../src/modules/chess/index.js";
import { manifest } from "../../src/modules/chess/manifest.js";
import { validateFen } from "../../src/modules/chess/chess/pgn.js";
import { validateEntryPayload } from "../../src/modules/chess/domain/entries.js";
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
    description: "Study the main lines",
    ...overrides,
  };
}

describe("Phase 6 Batch 2 Chess syllabus", () => {
  it("bumps the Chess module release and keeps schema version 1", () => {
    assert.equal(manifest.version, "1.3.0");
    assert.equal(manifest.schemaVersion, 1);
  });

  it("validates FEN and PGN for syllabus forms", () => {
    assert.equal(validateFen(START_FEN).ok, true);
    assert.equal(validateFen("not-a-fen").ok, false);

    const puzzle = validateEntryPayload("puzzle", {
      title: "Fork 1",
      fen: START_FEN,
      solutionPgn: "e4 e5",
      solveSide: "white",
    });
    assert.equal(puzzle.moveCount, 2);
    assert.equal(puzzle.fen, START_FEN);

    assert.throws(
      () =>
        validateEntryPayload("puzzle", {
          title: "Bad",
          fen: "not-a-fen",
          solutionPgn: "e4",
          solveSide: "white",
        }),
      /FEN is invalid/,
    );
  });

  it("stores nested Items and content on the mounted challenge only", async () => {
    resetModulePlatformStores();
    const platform = createInMemoryModulePlatform("chess", {
      notify() {},
      log() {},
    });
    const storage = createChessStoragePort(platform);
    const entries = createEntriesService(storage);
    const notes = createNotesService(storage);

    await notes.addNote("challenge-chess-1", "Keep this compatibility note");
    const lesson = await entries.createEntry("challenge-chess-1", "item", {
      title: "Lesson 1",
    });
    const nested = await entries.createEntry("challenge-chess-1", "item", {
      title: "Forks",
      parentId: lesson.id,
    });
    await entries.createEntry("challenge-chess-1", "puzzle", {
      title: "Fork puzzle",
      parentId: nested.id,
      fen: START_FEN,
      solutionPgn: "e4 e5",
      solveSide: "white",
    });
    await entries.createEntry("challenge-chess-2", "item", {
      title: "Other challenge item",
    });

    const first = await entries.listEntries("challenge-chess-1");
    const second = await entries.listEntries("challenge-chess-2");
    assert.equal(first.length, 3);
    assert.equal(second.length, 1);
    assert.equal(second[0].title, "Other challenge item");
    assert.equal(
      (await notes.listNotes("challenge-chess-1"))[0].text,
      "Keep this compatibility note",
    );

    const remaining = await entries.deleteEntry("challenge-chess-1", lesson.id);
    assert.equal(remaining.length, 0);
    assert.equal(
      (await notes.listNotes("challenge-chess-1"))[0].text,
      "Keep this compatibility note",
    );
  });

  it("follows listByChallenge pagination", async () => {
    const pages = [];
    const records = Array.from({ length: 3 }, (_, index) => ({
      recordId: `r${index + 1}`,
      challengeId: "challenge-chess-1",
      kind: "chess-entry",
      data: { type: "item", title: `Item ${index + 1}`, parentId: null },
      revision: 1,
    }));

    const storage = createChessStoragePort({
      storage: {
        async get() {},
        async put() {},
        async delete() {},
        async list() {
          return [];
        },
        async listByChallenge(_challengeId, { cursor, limit } = {}) {
          pages.push({ cursor: cursor || null, limit });
          const start = cursor
            ? records.findIndex((record) => record.recordId === cursor) + 1
            : 0;
          const slice = records.slice(start, start + 2);
          const nextCursor =
            start + 2 < records.length ? slice[slice.length - 1].recordId : null;
          return { records: slice, nextCursor };
        },
      },
    });

    const listed = await storage.listAllRecords("challenge-chess-1", {
      kind: "chess-entry",
    });
    assert.equal(listed.length, 3);
    assert.deepEqual(
      pages.map((page) => page.limit),
      [200, 200],
    );
  });

  it("mounts the syllabus without converting existing notes", async () => {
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
    assert.match(root.innerHTML, /Syllabus/);
    assert.match(root.innerHTML, /Preserved note/);
    assert.match(root.innerHTML, /Add Item/);
    assert.match(root.innerHTML, /Add syllabus note/);
    assert.match(root.innerHTML, /Standalone Chess Notebook browser data is not imported/);
    assert.match(root.innerHTML, /Export challenge data/);
    await instance.unmount();
  });

  it("keeps Chess module source free of IndexedDB, Drive, and copied storage files", async () => {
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
