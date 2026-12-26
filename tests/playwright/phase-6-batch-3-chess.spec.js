import { expect, test } from "@playwright/test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as XLSX from "xlsx";
import {
  APP_PATH,
  deleteLearniumDatabase,
  openApp,
  readDatabaseSnapshot,
} from "./idb-helpers.js";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

async function resetAndOpen(page) {
  await deleteLearniumDatabase(page);
  await openApp(page);
  await expect(page.locator("#storage-error")).toHaveCount(0);
}

async function createChessChallenge(page, title) {
  await page.goto(`${APP_PATH}#/challenges/new`);
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Module").selectOption("chess");
  await page.getByRole("button", { name: "Create Challenge" }).click();
  await expect(page.locator("#platform-root").getByRole("heading", { name: title })).toBeVisible();
}

async function writePuzzleWorkbook() {
  const dir = await mkdtemp(path.join(tmpdir(), "learnium-chess-import-"));
  const filePath = path.join(dir, "puzzles.xlsx");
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
      },
    ]),
    "Puzzles",
  );
  await writeFile(filePath, XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
  return filePath;
}

test.describe("Phase 6 Batch 3 Chess workflows", () => {
  test("trains a puzzle, analyses, imports, exports, and keeps isolation", async ({ page }) => {
    await resetAndOpen(page);
    await createChessChallenge(page, "Chess Batch 3 A");

    const moduleRoot = page.locator("#module-root");
    await moduleRoot.getByRole("textbox", { name: "Note", exact: true }).fill("Batch 3 preserved note");
    await moduleRoot.getByRole("button", { name: "Add note", exact: true }).click();
    await expect(moduleRoot.getByText("Batch 3 preserved note")).toBeVisible();

    await moduleRoot.getByRole("button", { name: "Add Puzzle" }).click();
    await moduleRoot.getByLabel("Puzzle name").fill("Fork puzzle");
    await moduleRoot.getByLabel("Starting position FEN").fill(START_FEN);
    await moduleRoot.getByLabel("Solution PGN").fill("e4 e5");
    await moduleRoot.getByRole("button", { name: "Create" }).click();
    await expect(moduleRoot.getByRole("heading", { name: "Fork puzzle" })).toBeVisible();

    await moduleRoot.getByRole("button", { name: "Solve" }).click();
    await expect(moduleRoot.locator("[data-board-host] .chess-board")).toBeVisible();
    await moduleRoot.locator('[data-square="e2"]').click();
    await moduleRoot.locator('[data-square="e4"]').click();
    await expect(moduleRoot.getByText("Training complete.")).toBeVisible();

    await moduleRoot.getByRole("button", { name: "Back to syllabus" }).click();
    await moduleRoot.getByRole("button", { name: "Analyse" }).click();
    await expect(moduleRoot.getByText("Analyse the position.")).toBeVisible();
    await moduleRoot.getByRole("button", { name: "Next move" }).click();
    await moduleRoot.getByLabel("Comment").fill("King pawn advance");
    await moduleRoot.getByRole("button", { name: "Save comment" }).click();
    await expect(moduleRoot.getByText("King pawn advance")).toBeVisible();

    await moduleRoot.getByRole("button", { name: "Back to syllabus" }).click();
    await moduleRoot.getByRole("button", { name: "Add Line" }).click();
    await moduleRoot.getByLabel("Line name").fill("Italian start");
    await moduleRoot.getByLabel("PGN from the standard starting position").fill("e4 e5");
    await moduleRoot.getByRole("button", { name: "Create" }).click();
    await expect(moduleRoot.getByRole("heading", { name: "Italian start" })).toBeVisible();
    await moduleRoot.getByRole("button", { name: "Train" }).click();
    await moduleRoot.locator('[data-square="e2"]').click();
    await moduleRoot.locator('[data-square="e4"]').click();
    await expect(moduleRoot.getByText("Training complete.")).toBeVisible();
    await moduleRoot.getByRole("button", { name: "Back to syllabus" }).click();

    await moduleRoot.getByRole("button", { name: "Add Diagram" }).click();
    await moduleRoot.getByLabel("Diagram name").fill("Start diagram");
    await moduleRoot.getByLabel("Position FEN").fill(START_FEN);
    await moduleRoot.getByRole("button", { name: "Create" }).click();
    await expect(moduleRoot.getByRole("heading", { name: "Start diagram" })).toBeVisible();
    await moduleRoot
      .locator("article", { hasText: "Start diagram" })
      .getByRole("button", { name: "Analyse" })
      .click();
    await expect(moduleRoot.locator("[data-board-host] .chess-board")).toBeVisible();
    await moduleRoot.getByRole("button", { name: "Back to syllabus" }).click();

    await moduleRoot.getByRole("button", { name: "Add Game" }).click();
    await moduleRoot.getByLabel("Full-game PGN").fill("1. e4 e5 2. Nf3 Nc6 1/2-1/2");
    await moduleRoot.getByRole("button", { name: "Create" }).click();
    await expect(moduleRoot.getByRole("heading", { name: "White vs Black" })).toBeVisible();
    await moduleRoot
      .locator("article", { hasText: "White vs Black" })
      .getByRole("button", { name: "Analyse" })
      .click();
    await moduleRoot.getByRole("button", { name: "Next move" }).click();
    await moduleRoot.getByRole("button", { name: "Back to syllabus" }).click();

    await moduleRoot.getByRole("button", { name: "Add syllabus note" }).click();
    await moduleRoot.getByLabel("Note title").fill("Key idea");
    await moduleRoot.getByLabel("Note text").fill("Control the centre");
    await moduleRoot.getByRole("button", { name: "Create" }).click();
    await moduleRoot.getByRole("button", { name: "View note" }).click();
    await expect(moduleRoot.getByText("Control the centre")).toBeVisible();
    await moduleRoot.getByRole("button", { name: "Back to syllabus" }).click();

    const workbookPath = await writePuzzleWorkbook();
    await moduleRoot.getByLabel("Import type").selectOption("puzzle");
    await moduleRoot.getByLabel("Workbook").setInputFiles(workbookPath);
    await expect(moduleRoot.getByText("1 accepted")).toBeVisible();
    await moduleRoot.getByRole("button", { name: "Import accepted rows" }).click();
    await expect(moduleRoot.getByRole("heading", { name: "Imported fork" })).toBeVisible();

    const downloadPromise = page.waitForEvent("download");
    await moduleRoot.getByRole("button", { name: "Export challenge data" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/learnium-chess-.*\.json/);

    await page.reload();
    await expect(page.locator("#module-root").getByText("Batch 3 preserved note")).toBeVisible();
    await expect(page.locator("#module-root").getByRole("heading", { name: "Fork puzzle" })).toBeVisible();
    await expect(page.locator("#module-root").getByRole("heading", { name: "Imported fork" })).toBeVisible();
    await page
      .locator("#module-root")
      .locator("article", { hasText: "Fork puzzle" })
      .getByRole("button", { name: "Analyse" })
      .click();
    await expect(page.locator("#module-root").getByText("King pawn advance")).toBeVisible();
    await page.locator("#module-root").getByRole("button", { name: "Back to syllabus" }).click();
    await page
      .locator("#module-root")
      .locator("article", { hasText: "Fork puzzle" })
      .getByRole("button", { name: "Solve" })
      .click();
    await expect(page.locator("#module-root").getByText("Last session:")).toBeVisible();

    await createChessChallenge(page, "Chess Batch 3 B");
    await expect(page.locator("#module-root").getByRole("heading", { name: "Chess Batch 3 B" })).toBeVisible();
    await expect(page.locator("#module-root").getByText("Batch 3 preserved note")).toHaveCount(0);
    await expect(page.locator("#module-root").getByRole("heading", { name: "Fork puzzle" })).toHaveCount(0);

    const snapshot = await readDatabaseSnapshot(page);
    const names = await page.evaluate(async () => {
      const databases = await indexedDB.databases?.();
      return Array.isArray(databases) ? databases.map((entry) => entry.name) : [];
    });
    expect(names).toContain("learnium-local");
    expect(names).not.toContain("chess-notebook-local");
    expect(snapshot.stores.chessEntries.rows.some((row) => row.kind === "chess-session")).toBe(true);
    expect(snapshot.stores.chessEntries.rows.some((row) => row.kind === "chess-annotation")).toBe(true);
    expect(snapshot.stores.chessEntries.rows.some((row) => row.kind === "chess-import")).toBe(true);
    expect(snapshot.stores.glEntries.rows).toEqual([]);
  });

  test("loads Chess in the Module Previewer through the production Runtime", async ({ page }) => {
    await resetAndOpen(page);
    await page.goto(`${APP_PATH}#/previewer`);
    await page.locator("#platform-root").getByRole("button", { name: /Chess/ }).click();
    await page.getByRole("button", { name: "Load module", exact: true }).click();
    const moduleRoot = page.locator("#module-root");
    await expect(moduleRoot.getByText("Chess Notebook", { exact: true })).toBeVisible();
    await expect(moduleRoot.getByText("previewer-test-chess")).toBeVisible();
    await expect(moduleRoot.getByRole("button", { name: "Export challenge data" })).toBeVisible();
    await moduleRoot.getByRole("button", { name: "Add Puzzle" }).click();
    await moduleRoot.getByLabel("Puzzle name").fill("Preview puzzle");
    await moduleRoot.getByLabel("Starting position FEN").fill(START_FEN);
    await moduleRoot.getByLabel("Solution PGN").fill("e4 e5");
    await moduleRoot.getByRole("button", { name: "Create" }).click();
    await expect(moduleRoot.getByRole("heading", { name: "Preview puzzle" })).toBeVisible();

    await page.goto(`${APP_PATH}#/challenges`);
    await expect(page.getByText("Preview puzzle")).toHaveCount(0);
  });
});
