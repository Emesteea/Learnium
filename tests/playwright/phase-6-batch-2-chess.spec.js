import { expect, test } from "@playwright/test";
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

test.describe("Phase 6 Batch 2 Chess syllabus", () => {
  test("creates nested Items and a puzzle, and keeps notes isolated", async ({ page }) => {
    await resetAndOpen(page);
    await createChessChallenge(page, "Chess Batch 2 A");

    const moduleRoot = page.locator("#module-root");
    await expect(moduleRoot.getByRole("heading", { name: "Syllabus" })).toBeVisible();
    await moduleRoot.getByRole("textbox", { name: "Note", exact: true }).fill("Batch 2 preserved note");
    await moduleRoot.getByRole("button", { name: "Add note", exact: true }).click();
    await expect(moduleRoot.getByText("Batch 2 preserved note")).toBeVisible();

    await moduleRoot.getByRole("button", { name: "Add Item" }).click();
    await moduleRoot.getByLabel("Title", { exact: true }).fill("Lesson 1");
    await moduleRoot.getByRole("button", { name: "Create" }).click();
    await expect(moduleRoot.getByRole("heading", { name: "Lesson 1" })).toBeVisible();

    await moduleRoot.getByRole("button", { name: "Open Item" }).click();
    await expect(moduleRoot.getByText("Inside Item Lesson 1")).toBeVisible();
    await moduleRoot.getByRole("button", { name: "Add Item" }).click();
    await moduleRoot.getByLabel("Title", { exact: true }).fill("Forks");
    await moduleRoot.getByRole("button", { name: "Create" }).click();
    await expect(moduleRoot.getByRole("heading", { name: "Forks" })).toBeVisible();

    await moduleRoot.getByRole("button", { name: "Add Puzzle" }).click();
    await moduleRoot.getByLabel("Puzzle name").fill("Fork puzzle");
    await moduleRoot.getByLabel("Starting position FEN").fill(START_FEN);
    await moduleRoot.getByLabel("Solution PGN").fill("e4 e5");
    await moduleRoot.getByRole("button", { name: "Create" }).click();
    await expect(moduleRoot.getByRole("heading", { name: "Fork puzzle" })).toBeVisible();

    await moduleRoot.getByRole("button", { name: "Add Puzzle" }).click();
    await moduleRoot.getByLabel("Puzzle name").fill("Broken puzzle");
    await moduleRoot.getByLabel("Starting position FEN").fill("not-a-fen");
    await moduleRoot.getByLabel("Solution PGN").fill("e4");
    await moduleRoot.getByRole("button", { name: "Create" }).click();
    await expect(moduleRoot.getByRole("alert")).toContainText("FEN is invalid");

    await page.reload();
    await expect(page.locator("#module-root").getByText("Batch 2 preserved note")).toBeVisible();
    await expect(page.locator("#module-root").getByRole("heading", { name: "Lesson 1" })).toBeVisible();

    await createChessChallenge(page, "Chess Batch 2 B");
    await expect(page.locator("#module-root").getByRole("heading", { name: "Chess Batch 2 B" })).toBeVisible();
    await expect(page.locator("#module-root").getByText("Batch 2 preserved note")).toHaveCount(0);
    await expect(page.locator("#module-root").getByRole("heading", { name: "Lesson 1" })).toHaveCount(0);

    const snapshot = await readDatabaseSnapshot(page);
    const names = await page.evaluate(async () => {
      const databases = await indexedDB.databases?.();
      return Array.isArray(databases) ? databases.map((entry) => entry.name) : [];
    });
    expect(names).toContain("learnium-local");
    expect(names).not.toContain("chess-notebook-local");
    expect(snapshot.stores.chessEntries.rows.some((row) => row.kind === "chess-notes")).toBe(true);
    expect(snapshot.stores.chessEntries.rows.some((row) => row.kind === "chess-entry")).toBe(true);
    expect(snapshot.stores.glEntries.rows).toEqual([]);
  });
});
