import { expect, test } from "@playwright/test";
import {
  APP_PATH,
  deleteLearniumDatabase,
  openApp,
  readDatabaseSnapshot,
  seedVersion1Database,
} from "./idb-helpers.js";

const CORE = {
  db: "/Learnium/src/core/database/learnium-db.js",
  repo: "/Learnium/src/core/database/challenge-repository.js",
  schema: "/Learnium/src/core/database/schema.js",
  idb: "/Learnium/src/core/database/idb.js",
  registry: "/Learnium/src/core/modules/install-discovered-modules.js",
};

async function resetAndOpen(page) {
  await deleteLearniumDatabase(page);
  await openApp(page);
  await expect(page.locator("#storage-error")).toHaveCount(0);
}

async function createChallengeThroughUi(page, { title, systemId = "chess", description = "" }) {
  await page.goto(`${APP_PATH}#/challenges/new`);
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Module").selectOption(systemId);
  if (description) {
    await page.getByLabel("Description").fill(description);
  }
  await page.getByRole("button", { name: "Create Challenge" }).click();
  await expect(page.locator("#platform-root").getByRole("heading", { name: title })).toBeVisible();
}

test.describe("Phase 4 Batch 1 IndexedDB", () => {
  test("creates the version 2 database and empty module stores", async ({ page }) => {
    await resetAndOpen(page);
    const snapshot = await readDatabaseSnapshot(page);

    expect(snapshot.version).toBe(4);
    expect(snapshot.storeNames.sort()).toEqual(
      [
        "challenges",
        "modules",
        "settings",
        "syncMeta",
        "changeJournal",
        "tombstones",
        "chessEntries",
        "glEntries",
        "syncOutbox",
        "syncConflicts",
        "appliedRemote",
      ].sort(),
    );
    expect(snapshot.stores.challenges.indexNames.sort()).toEqual(
      ["byStatus", "bySystemId", "byUpdatedAt"].sort(),
    );
    expect(snapshot.stores.changeJournal.indexNames.sort()).toEqual(
      ["bySeq", "byChallengeId", "byRecordedAt", "byEntity"].sort(),
    );
    expect(snapshot.stores.tombstones.indexNames.sort()).toEqual(
      ["byEntity", "byChallengeId", "byDeletedAt"].sort(),
    );
    expect(snapshot.stores.chessEntries.rows).toEqual([]);
    expect(snapshot.stores.glEntries.rows).toEqual([]);
    expect(snapshot.stores.modules.rows.map((row) => row.systemId).sort()).toEqual([
      "chess",
      "general-learning",
    ]);
    expect(snapshot.stores.syncMeta.rows.map((row) => row.key).sort()).toEqual(
      [
        "createdAt",
        "databaseSchemaVersion",
        "deviceId",
        "journalSeq",
        "uploadedJournalSeq",
        "datasetId",
        "joinedDataset",
        "startPageToken",
        "syncStatus",
        "keepSeparate",
        "driveSessionWanted",
      ].sort(),
    );
  });

  test("upgrades version 1 and preserves every challenge", async ({ page }) => {
    await seedVersion1Database(page, [
      {
        challengeId: "challenge-keep",
        title: "Kept challenge",
        systemId: "chess",
        status: "active",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        description: "Survive upgrade",
      },
      {
        challengeId: "challenge-unknown",
        title: "Unknown module",
        systemId: "legacy-notebook",
        status: "completed",
        createdAt: "2026-01-02T00:00:00.000Z",
        updatedAt: "2026-01-02T00:00:00.000Z",
      },
    ]);

    await openApp(page);
    const snapshot = await readDatabaseSnapshot(page);
    const kept = snapshot.stores.challenges.rows.find(
      (row) => row.challengeId === "challenge-keep",
    );
    const unknown = snapshot.stores.challenges.rows.find(
      (row) => row.challengeId === "challenge-unknown",
    );

    expect(snapshot.version).toBe(4);
    expect(kept).toMatchObject({
      title: "Kept challenge",
      systemId: "chess",
      description: "Survive upgrade",
      revision: 1,
    });
    expect(unknown).toMatchObject({
      title: "Unknown module",
      systemId: "legacy-notebook",
      status: "completed",
      revision: 1,
    });

    await page.goto(`${APP_PATH}#/challenge/challenge-unknown/edit`);
    await expect(page.getByText("legacy-notebook")).toBeVisible();
    await page.getByLabel("Title").fill("Unknown module edited");
    await page.getByRole("button", { name: "Save Challenge" }).click();
    await expect(page.locator("#platform-root").getByRole("heading", { name: "Unknown module edited" })).toBeVisible();

    const afterEdit = await readDatabaseSnapshot(page);
    const edited = afterEdit.stores.challenges.rows.find(
      (row) => row.challengeId === "challenge-unknown",
    );
    expect(edited.systemId).toBe("legacy-notebook");
    expect(edited.revision).toBe(2);
  });

  test("journals challenge CRUD atomically and keeps notes out of module stores", async ({
    page,
  }) => {
    await resetAndOpen(page);
    await createChallengeThroughUi(page, {
      title: "Journaled challenge",
      systemId: "general-learning",
      description: "Batch 1",
    });

    let snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.stores.challenges.rows).toHaveLength(1);
    expect(snapshot.stores.challenges.rows[0].revision).toBe(1);
    expect(snapshot.stores.changeJournal.rows).toHaveLength(1);
    expect(snapshot.stores.changeJournal.rows[0]).toMatchObject({
      operation: "create",
      entityType: "challenge",
      revision: 1,
    });
    expect(snapshot.stores.changeJournal.rows[0].payload.title).toBe("Journaled challenge");

    await page.getByRole("link", { name: "Edit" }).click();
    await page.getByLabel("Title").fill("Journaled challenge updated");
    await page.getByRole("button", { name: "Save Challenge" }).click();
    await expect(page.locator("#platform-root").getByRole("heading", { name: "Journaled challenge updated" })).toBeVisible();

    snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.stores.challenges.rows[0].revision).toBe(2);
    expect(snapshot.stores.changeJournal.rows).toHaveLength(2);

    await page.getByRole("button", { name: "Complete" }).click();
    await expect(page.locator("#platform-root").getByRole("definition").filter({ hasText: "Completed" })).toBeVisible();

    snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.stores.challenges.rows[0].status).toBe("completed");
    expect(snapshot.stores.challenges.rows[0].revision).toBe(3);

    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Delete challenge" }).click();
    await expect(page.getByRole("heading", { name: "Challenges" })).toBeVisible();

    snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.stores.challenges.rows).toHaveLength(0);
    expect(snapshot.stores.tombstones.rows).toHaveLength(1);
    expect(snapshot.stores.tombstones.rows[0]).toMatchObject({
      entityType: "challenge",
      entityId: snapshot.stores.tombstones.rows[0].challengeId,
    });
    expect(snapshot.stores.changeJournal.rows.map((row) => row.operation).sort()).toEqual(
      ["create", "delete", "update", "update"].sort(),
    );
    expect(snapshot.stores.changeJournal.rows.some((row) => row.operation === "delete")).toBe(true);
    expect(snapshot.stores.chessEntries.rows).toEqual([]);
    expect(snapshot.stores.glEntries.rows).toEqual([]);
  });

  test("create form lists registered modules and repository rejects unavailable ids", async ({
    page,
  }) => {
    await resetAndOpen(page);
    await page.goto(`${APP_PATH}#/challenges/new`);
    const options = await page.locator("#challenge-module option").allTextContents();
    expect(options).toContain("Chess");
    expect(options).toContain("General Learning");
    expect(options.join(" ")).not.toMatch(/Choose Chess or General Learning/);

    const rejection = await page.evaluate(async (repoPath) => {
      const repo = await import(repoPath);
      try {
        await repo.createChallenge({
          title: "Should fail",
          systemId: "not-registered",
        });
        return { ok: true };
      } catch (error) {
        return { ok: false, code: error.code, message: error.message };
      }
    }, CORE.repo);

    expect(rejection.ok).toBe(false);
    expect(rejection.code).toBe("STORAGE_VALIDATION");
  });

  test("transaction abort leaves challenge and journal unchanged", async ({ page }) => {
    await resetAndOpen(page);
    await createChallengeThroughUi(page, { title: "Abort source" });
    const before = await readDatabaseSnapshot(page);

    const aborted = await page.evaluate(async ({ dbPath, idbPath, schemaPath }) => {
      const dbApi = await import(dbPath);
      const idb = await import(idbPath);
      const schema = await import(schemaPath);
      const db = dbApi.getLearniumDatabase();
      try {
        await idb.runTransaction(db, schema.CHALLENGE_WRITE_STORES, "readwrite", (ctx, helpers) => {
          helpers.request(ctx.store(schema.CHALLENGES_STORE).getAll(), (rows) => {
            const current = rows[0];
            helpers.request(
              ctx.store(schema.CHALLENGES_STORE).put({
                ...current,
                title: "Should not persist",
                revision: current.revision + 1,
              }),
              () => {
                helpers.fail(new Error("forced abort"));
              },
            );
          });
        });
        return { aborted: false };
      } catch (error) {
        return { aborted: true, message: error.message };
      }
    }, { dbPath: CORE.db, idbPath: CORE.idb, schemaPath: CORE.schema });

    expect(aborted.aborted).toBe(true);
    const after = await readDatabaseSnapshot(page);
    expect(after.stores.challenges.rows).toEqual(before.stores.challenges.rows);
    expect(after.stores.changeJournal.rows).toEqual(before.stores.changeJournal.rows);
  });

  test("transaction lifetime keeps get-then-put updates durable", async ({ page }) => {
    await resetAndOpen(page);
    await createChallengeThroughUi(page, { title: "Lifetime one" });

    for (let index = 0; index < 5; index += 1) {
      await page.getByRole("link", { name: "Edit" }).click();
      await page.getByLabel("Title").fill(`Lifetime ${index + 2}`);
      await page.getByRole("button", { name: "Save Challenge" }).click();
      await expect(page.locator("#platform-root").getByRole("heading", { name: `Lifetime ${index + 2}` })).toBeVisible();
    }

    const snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.stores.challenges.rows[0].title).toBe("Lifetime 6");
    expect(snapshot.stores.challenges.rows[0].revision).toBe(6);
    expect(snapshot.stores.changeJournal.rows).toHaveLength(6);
  });

  test("same-tab write queue and stale revision conflicts", async ({ page }) => {
    await resetAndOpen(page);
    await createChallengeThroughUi(page, { title: "Conflict source" });
    const snapshot = await readDatabaseSnapshot(page);
    const challenge = snapshot.stores.challenges.rows[0];

    const result = await page.evaluate(
      async ({ repoPath, challengeId, revision }) => {
        const repo = await import(repoPath);
        const first = repo.updateChallenge(challengeId, {
          title: "First queued write",
          revision,
        });
        const second = repo.updateChallenge(challengeId, {
          title: "Stale queued write",
          revision,
        });
        const settled = await Promise.allSettled([first, second]);
        return settled.map((entry) =>
          entry.status === "fulfilled"
            ? { ok: true, title: entry.value.title, revision: entry.value.revision }
            : { ok: false, code: entry.reason.code },
        );
      },
      {
        repoPath: CORE.repo,
        challengeId: challenge.challengeId,
        revision: challenge.revision,
      },
    );

    expect(result[0]).toMatchObject({ ok: true, title: "First queued write", revision: 2 });
    expect(result[1]).toMatchObject({ ok: false, code: "STORAGE_CONFLICT" });

    const after = await readDatabaseSnapshot(page);
    expect(after.stores.challenges.rows[0].title).toBe("First queued write");
    expect(after.stores.challenges.rows[0].revision).toBe(2);
  });

  test("two tabs can open version 2 together", async ({ browser }) => {
    const context = await browser.newContext();
    const first = await context.newPage();
    const second = await context.newPage();
    await resetAndOpen(first);
    await openApp(second);

    const firstVersion = await first.evaluate(async (dbPath) => {
      const dbApi = await import(dbPath);
      return dbApi.getLearniumDatabase().version;
    }, CORE.db);
    const secondVersion = await second.evaluate(async (dbPath) => {
      const dbApi = await import(dbPath);
      return dbApi.getLearniumDatabase().version;
    }, CORE.db);

    expect(firstVersion).toBe(4);
    expect(secondVersion).toBe(4);
    await context.close();
  });

  test("versionchange marks the old tab stale and rejects writes", async ({ browser }) => {
    const context = await browser.newContext();
    const first = await context.newPage();
    await resetAndOpen(first);
    await createChallengeThroughUi(first, { title: "Stale tab source" });

    const upgrader = await context.newPage();
    await upgrader.goto(APP_PATH);
    await upgrader.evaluate(async () => {
      const dbApi = await import("/Learnium/src/core/database/learnium-db.js");
      dbApi.closeLearniumDatabase();
      await new Promise((resolve, reject) => {
        const request = indexedDB.open("learnium-local", 5);
        request.onupgradeneeded = () => {};
        request.onsuccess = () => {
          request.result.close();
          resolve();
        };
        request.onerror = () => reject(request.error);
      });
    });

    await expect(first.locator("#storage-error")).toContainText("Reload this page");

    const writeResult = await first.evaluate(async (repoPath) => {
      const repo = await import(repoPath);
      try {
        await repo.createChallenge({ title: "Should not write", systemId: "chess" });
        return { ok: true };
      } catch (error) {
        return { ok: false, code: error.code };
      }
    }, CORE.repo);

    expect(writeResult).toMatchObject({ ok: false, code: "STORAGE_STALE_CONNECTION" });

    const reopen = await first.evaluate(async (dbPath) => {
      const dbApi = await import(dbPath);
      try {
        await dbApi.openLearniumDatabase();
        return { reopened: true };
      } catch (error) {
        return { reopened: false, code: error.code };
      }
    }, CORE.db);
    expect(reopen).toMatchObject({ reopened: false, code: "STORAGE_STALE_CONNECTION" });

    await context.close();
  });

  test("blocked upgrade retries then reports failure", async ({ browser }) => {
    const context = await browser.newContext();
    const holder = await context.newPage();
    await seedVersion1Database(holder, [
      {
        challengeId: "blocked-v1",
        title: "Held version 1",
        systemId: "chess",
        status: "active",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ]);
    await holder.evaluate(async () => {
      window.__heldLearniumDb = await new Promise((resolve, reject) => {
        const request = indexedDB.open("learnium-local", 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    });

    const opener = await context.newPage();
    await opener.goto(APP_PATH);
    await expect(opener.locator("#storage-error")).toContainText("blocked", {
      timeout: 15_000,
    });

    await holder.evaluate(() => window.__heldLearniumDb?.close());
    await context.close();
  });

  test("reload keeps challenges and a newer database version fails safely", async ({ page }) => {
    await resetAndOpen(page);
    await createChallengeThroughUi(page, { title: "Reload survivor" });
    await page.reload();
    await page.goto(`${APP_PATH}#/challenges`);
    await expect(page.getByText("Reload survivor")).toBeVisible();

    await page.evaluate(async () => {
      const dbApi = await import("/Learnium/src/core/database/learnium-db.js");
      dbApi.closeLearniumDatabase();
      await new Promise((resolve, reject) => {
        const request = indexedDB.open("learnium-local", 5);
        request.onupgradeneeded = () => {};
        request.onsuccess = () => {
          request.result.close();
          resolve();
        };
        request.onerror = () => reject(request.error);
      });
    });

    const newer = await page.evaluate(async () => {
      const dbApi = await import("/Learnium/src/core/database/learnium-db.js");
      try {
        await dbApi.openLearniumDatabase();
        return { opened: true };
      } catch (error) {
        return { opened: false, message: error.message };
      }
    });

    expect(newer.opened).toBe(false);
    expect(newer.message).toMatch(/newer than this app/i);
  });
});
