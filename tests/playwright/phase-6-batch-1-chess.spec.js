import { expect, test } from "@playwright/test";
import {
  APP_PATH,
  deleteLearniumDatabase,
  openApp,
  readDatabaseSnapshot,
} from "./idb-helpers.js";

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

test.describe("Phase 6 Batch 1 Chess module", () => {
  test("mounts Chess Notebook for the Learnium challenge and keeps notes isolated", async ({
    page,
  }) => {
    await resetAndOpen(page);
    await createChessChallenge(page, "Chess Batch 1 A");

    const moduleRoot = page.locator("#module-root");
    await expect(moduleRoot).toBeVisible();
    await expect(moduleRoot).toHaveAttribute("data-system-id", "chess");
    await expect(moduleRoot.getByText("Chess Notebook", { exact: true })).toBeVisible();
    await expect(moduleRoot.getByRole("heading", { name: "Chess Batch 1 A" })).toBeVisible();
    await expect(moduleRoot.getByText("Learnium Core").first()).toBeVisible();
    await expect(page.locator("#platform-root").getByRole("button", { name: "Delete" })).toBeVisible();

    await moduleRoot.getByRole("textbox", { name: "Note", exact: true }).fill("Batch 1 chess note");
    await moduleRoot.getByRole("button", { name: "Add note", exact: true }).click();
    await expect(moduleRoot.getByText("Batch 1 chess note")).toBeVisible();

    await createChessChallenge(page, "Chess Batch 1 B");
    await expect(page.locator("#module-root").getByRole("heading", { name: "Chess Batch 1 B" })).toBeVisible();
    await expect(page.locator("#module-root").getByText("Batch 1 chess note")).toHaveCount(0);

    const snapshot = await readDatabaseSnapshot(page);
    const names = await page.evaluate(async () => {
      const databases = await indexedDB.databases?.();
      return Array.isArray(databases) ? databases.map((entry) => entry.name) : [];
    });
    expect(names).toContain("learnium-local");
    expect(names).not.toContain("chess-notebook-local");
    expect(snapshot.stores.chessEntries.rows.length).toBeGreaterThanOrEqual(1);
    expect(snapshot.stores.glEntries.rows).toEqual([]);
  });

  test("does not treat a General Learning challenge as Chess Notebook", async ({ page }) => {
    await resetAndOpen(page);
    await page.goto(`${APP_PATH}#/challenges/new`);
    await page.getByLabel("Title").fill("Learning Batch 1");
    await page.getByLabel("Module").selectOption("general-learning");
    await page.getByRole("button", { name: "Create Challenge" }).click();
    await expect(page.locator("#module-root").getByText("General Learning reference module")).toBeVisible();
    await expect(page.locator("#module-root").getByText("Chess Notebook")).toHaveCount(0);
  });
});
