import { expect, test } from "@playwright/test";
import {
  APP_PATH,
  deleteLearniumDatabase,
  openApp,
  readDatabaseSnapshot,
} from "./idb-helpers.js";

const CORE = {
  db: "/Learnium/src/core/database/learnium-db.js",
  repo: "/Learnium/src/core/database/challenge-repository.js",
  platform: "/Learnium/src/core/modules/platform-services.js",
  records: "/Learnium/src/core/database/module-record-repository.js",
  schema: "/Learnium/src/core/database/schema.js",
  integrity: "/Learnium/src/core/database/integrity.js",
  export: "/Learnium/src/core/database/json-export.js",
  meta: "/Learnium/src/core/database/sync-meta.js",
  availability: "/Learnium/src/core/database/module-availability.js",
};

async function resetAndOpen(page) {
  await deleteLearniumDatabase(page);
  await openApp(page);
  await expect(page.locator("#storage-error")).toHaveCount(0);
}

async function createChallengeThroughUi(page, { title, systemId = "chess", description = "" }) {
  await page.goto(`${APP_PATH}#/challenges/new`);
  await expect(page.getByRole("heading", { name: "Create challenge" })).toBeVisible();
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Module").selectOption(systemId);
  if (description) {
    await page.getByLabel("Description").fill(description);
  }
  await page.getByRole("button", { name: "Create Challenge" }).click();
  await expect(page.locator("#platform-root").getByRole("heading", { name: title })).toBeVisible();
}

async function addNote(page, text) {
  const moduleRoot = page.locator("#module-root");
  await moduleRoot.getByLabel("Note", { exact: true }).fill(text);
  await moduleRoot.getByRole("button", { name: "Add note" }).click();
  await expect(moduleRoot.getByText(text)).toBeVisible();
}

async function currentChallengeId(page) {
  const snapshot = await readDatabaseSnapshot(page);
  return snapshot.stores.challenges.rows[0].challengeId;
}

test.describe("Phase 4 Batch 3 IndexedDB", () => {
  test("tombstoned ids cannot be rewritten and failed writes leave no journal", async ({ page }) => {
    await resetAndOpen(page);
    await createChallengeThroughUi(page, { title: "Tombstone gate", systemId: "chess" });
    await addNote(page, "Keep until delete");
    const challengeId = await currentChallengeId(page);

    const recordId = await page.evaluate(
      async ({ platformPath, challengeId }) => {
        const platformApi = await import(platformPath);
        const chess = platformApi.createModulePlatform("chess", { challengeId });
        const extra = await chess.storage.putRecord({
          challengeId,
          kind: "chess-session",
          data: { cursor: 1 },
        });
        await chess.storage.deleteRecord(extra.recordId);
        return extra.recordId;
      },
      { platformPath: CORE.platform, challengeId },
    );

    const afterRecordDelete = await readDatabaseSnapshot(page);
    const journalAfterRecordDelete = afterRecordDelete.stores.changeJournal.rows.length;

    const rewriteRecord = await page.evaluate(
      async ({ platformPath, challengeId, recordId }) => {
        const platformApi = await import(platformPath);
        const chess = platformApi.createModulePlatform("chess", { challengeId });
        try {
          await chess.storage.putRecord({
            recordId,
            challengeId,
            kind: "chess-session",
            data: { cursor: 2 },
          });
          return { ok: true };
        } catch (error) {
          return { ok: false, code: error.code, message: error.message };
        }
      },
      { platformPath: CORE.platform, challengeId, recordId },
    );
    expect(rewriteRecord).toMatchObject({ ok: false, code: "STORAGE_FORBIDDEN" });

    await page.locator("#platform-root").getByRole("button", { name: "Delete" }).click();
    await expect(page.locator("#delete-challenge-copy")).toContainText(
      "specialised learning records",
    );
    await page.getByRole("button", { name: "Delete challenge" }).click();
    await expect(page.getByRole("heading", { name: "Challenges" })).toBeVisible();

    const afterDelete = await readDatabaseSnapshot(page);
    expect(afterDelete.stores.challenges.rows).toEqual([]);
    expect(afterDelete.stores.chessEntries.rows).toEqual([]);
    expect(
      afterDelete.stores.tombstones.rows.some(
        (row) => row.entityType === "challenge" && row.entityId === challengeId,
      ),
    ).toBe(true);
    expect(
      afterDelete.stores.tombstones.rows.some(
        (row) => row.entityType === "module-record" && row.entityId === challengeId,
      ),
    ).toBe(true);

    await page.evaluate(
      async ({ challengeId }) => {
        const dbApi = await import("/Learnium/src/core/database/learnium-db.js");
        dbApi.closeLearniumDatabase();
        const db = await new Promise((resolve, reject) => {
          const request = indexedDB.open("learnium-local");
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        await new Promise((resolve, reject) => {
          const tx = db.transaction(["challenges", "chessEntries"], "readwrite");
          tx.objectStore("challenges").put({
            challengeId,
            title: "Resurrected",
            systemId: "chess",
            status: "active",
            revision: 1,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          });
          tx.objectStore("chessEntries").put({
            recordId: challengeId,
            challengeId,
            systemId: "chess",
            kind: "chess-notes",
            data: { notes: [] },
            revision: 1,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        });
      },
      { challengeId },
    );

    await openApp(page);
    const rewriteChallenge = await page.evaluate(
      async ({ repoPath, platformPath, challengeId }) => {
        const repo = await import(repoPath);
        const platformApi = await import(platformPath);
        const chess = platformApi.createModulePlatform("chess", { challengeId });
        const attempts = {};
        try {
          await repo.updateChallenge(challengeId, { title: "Nope" });
          attempts.update = { ok: true };
        } catch (error) {
          attempts.update = { ok: false, code: error.code };
        }
        try {
          await chess.storage.put({
            challengeId,
            kind: "chess-notes",
            notes: [{ id: "n1", text: "rewrite" }],
          });
          attempts.put = { ok: true };
        } catch (error) {
          attempts.put = { ok: false, code: error.code };
        }
        return attempts;
      },
      { repoPath: CORE.repo, platformPath: CORE.platform, challengeId },
    );

    expect(rewriteChallenge.update).toMatchObject({ ok: false, code: "STORAGE_FORBIDDEN" });
    expect(rewriteChallenge.put).toMatchObject({ ok: false, code: "STORAGE_FORBIDDEN" });

    const afterRewrite = await readDatabaseSnapshot(page);
    expect(afterRewrite.stores.challenges.rows[0].title).toBe("Resurrected");
    expect(afterRewrite.stores.chessEntries.rows[0].data.notes).toEqual([]);
    expect(afterRewrite.stores.changeJournal.rows.length).toBeGreaterThanOrEqual(
      journalAfterRecordDelete,
    );
    expect(
      afterRewrite.stores.changeJournal.rows.some(
        (row) => row.operation === "update" && row.payload?.title === "Nope",
      ),
    ).toBe(false);
  });

  test("integrity scan reports orphans and does not modify data", async ({ page }) => {
    await resetAndOpen(page);
    await createChallengeThroughUi(page, { title: "Integrity host", systemId: "chess" });
    await addNote(page, "Host note");

    await page.evaluate(async () => {
      const dbApi = await import("/Learnium/src/core/database/learnium-db.js");
      dbApi.closeLearniumDatabase();
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("learnium-local");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction("chessEntries", "readwrite");
        tx.objectStore("chessEntries").put({
          recordId: "orphan-record",
          challengeId: "missing-challenge",
          systemId: "chess",
          kind: "chess-notes",
          data: { notes: [{ id: "o1", text: "Orphan note" }] },
          revision: 1,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      });
    });

    await openApp(page);
    const before = await readDatabaseSnapshot(page);
    const report = await page.evaluate(async (integrityPath) => {
      const integrity = await import(integrityPath);
      return integrity.scanIntegrity();
    }, CORE.integrity);
    const after = await readDatabaseSnapshot(page);

    expect(report.ok).toBe(true);
    expect(report.status).toBe("issues");
    expect(
      report.issues.some(
        (issue) =>
          issue.recordId === "orphan-record" &&
          issue.reason.includes("orphaned"),
      ),
    ).toBe(true);
    expect(after.stores.chessEntries.rows).toEqual(before.stores.chessEntries.rows);
    expect(after.stores.challenges.rows).toEqual(before.stores.challenges.rows);

    const failed = await page.evaluate(async ({ dbPath, integrityPath }) => {
      const dbApi = await import(dbPath);
      const integrity = await import(integrityPath);
      dbApi.closeLearniumDatabase();
      return integrity.scanIntegrity();
    }, { dbPath: CORE.db, integrityPath: CORE.integrity });
    expect(failed.ok).toBe(false);
    expect(failed.status).toBe("failed");
    expect(failed.issues).toEqual([]);
  });

  test("unavailable module rows stay stored and create still uses available modules", async ({ page }) => {
    await resetAndOpen(page);
    await page.evaluate(async () => {
      const dbApi = await import("/Learnium/src/core/database/learnium-db.js");
      dbApi.closeLearniumDatabase();
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("learnium-local");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction(["modules", "challenges"], "readwrite");
        tx.objectStore("modules").put({
          systemId: "legacy-notebook",
          schemaVersion: 1,
          storeNames: [],
          availability: "available",
          updatedAt: "2026-01-01T00:00:00.000Z",
        });
        tx.objectStore("challenges").put({
          challengeId: "legacy-keep",
          title: "Unavailable module challenge",
          systemId: "legacy-notebook",
          status: "active",
          revision: 1,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      });
    });

    await openApp(page);
    const snapshot = await readDatabaseSnapshot(page);
    const legacyModule = snapshot.stores.modules.rows.find(
      (row) => row.systemId === "legacy-notebook",
    );
    const chessModule = snapshot.stores.modules.rows.find((row) => row.systemId === "chess");
    expect(legacyModule.availability).toBe("unavailable");
    expect(chessModule.availability).toBe("available");
    expect(snapshot.stores.challenges.rows[0].systemId).toBe("legacy-notebook");
    expect(snapshot.stores.modules.rows.some((row) => row.systemId === "legacy-notebook")).toBe(
      true,
    );

    await page.goto(`${APP_PATH}#/challenge/legacy-keep`);
    await expect(page.locator("#platform-root .challenge-unavailable").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Unavailable module challenge" })).toBeVisible();

    await page.goto(`${APP_PATH}#/challenges/new`);
    const options = await page.getByLabel("Module").locator("option").allTextContents();
    expect(options.join(" ")).toContain("Chess");
    expect(options.join(" ")).not.toContain("legacy-notebook");

    const rejected = await page.evaluate(async (repoPath) => {
      const repo = await import(repoPath);
      try {
        await repo.createChallenge({ title: "Nope", systemId: "legacy-notebook" });
        return { ok: true };
      } catch (error) {
        return { ok: false, code: error.code };
      }
    }, CORE.repo);
    expect(rejected).toMatchObject({ ok: false, code: "STORAGE_VALIDATION" });
  });

  test("deviceId stays stable and schema metadata is present", async ({ page }) => {
    await resetAndOpen(page);
    const first = await readDatabaseSnapshot(page);
    const deviceId = first.stores.syncMeta.rows.find((row) => row.key === "deviceId").value;
    expect(typeof deviceId).toBe("string");
    expect(deviceId.length).toBeGreaterThan(0);
    expect(first.stores.syncMeta.rows.find((row) => row.key === "databaseSchemaVersion").value).toBe(
      4,
    );
    expect(
      Number.isInteger(first.stores.syncMeta.rows.find((row) => row.key === "journalSeq").value),
    ).toBe(true);

    await page.reload();
    await expect(page.locator("#platform-root")).toBeVisible();
    const second = await readDatabaseSnapshot(page);
    expect(second.stores.syncMeta.rows.find((row) => row.key === "deviceId").value).toBe(deviceId);

    await page.evaluate(async () => {
      const dbApi = await import("/Learnium/src/core/database/learnium-db.js");
      dbApi.closeLearniumDatabase();
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("learnium-local");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction("syncMeta", "readwrite");
        tx.objectStore("syncMeta").delete("deviceId");
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      });
    });

    await openApp(page);
    const regenerated = await readDatabaseSnapshot(page);
    const nextId = regenerated.stores.syncMeta.rows.find((row) => row.key === "deviceId").value;
    expect(typeof nextId).toBe("string");
    expect(nextId).not.toBe(deviceId);
  });

  test("JSON export downloads a consistent snapshot and handles empty or failed reads", async ({ page }) => {
    await resetAndOpen(page);

    await page.goto(`${APP_PATH}#/help`);
    await expect(page.getByRole("heading", { name: "Help" })).toBeVisible();
    const emptyExport = await page.evaluate(async (exportPath) => {
      const exportApi = await import(exportPath);
      return exportApi.buildLearniumExport();
    }, CORE.export);
    expect(emptyExport.filename).toMatch(/^learnium-local-export-.*\.json$/);
    const emptyJson = JSON.parse(emptyExport.json);
    expect(emptyJson.format).toBe("learnium-local-export");
    expect(emptyJson.schema.deviceId).toBeTruthy();
    expect(emptyJson.stores.challenges).toEqual([]);
    expect(emptyJson.stores.chessEntries).toEqual([]);

    const emptyDownloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download JSON export" }).click();
    const emptyDownload = await emptyDownloadPromise;
    expect(emptyDownload.suggestedFilename()).toMatch(/^learnium-local-export-.*\.json$/);

    await page.evaluate(async ({ repoPath, platformPath }) => {
      const repo = await import(repoPath);
      const platformApi = await import(platformPath);
      const created = await repo.createChallenge({
        title: "Export me",
        systemId: "chess",
      });
      const chess = platformApi.createModulePlatform("chess", {
        challengeId: created.challengeId,
      });
      await chess.storage.put({
        challengeId: created.challengeId,
        kind: "chess-notes",
        notes: [{ id: "n1", text: "Exported note", createdAt: "2026-01-01T00:00:00.000Z" }],
      });
      await repo.deleteChallenge(created.challengeId);
      const kept = await repo.createChallenge({
        title: "Keep export",
        systemId: "general-learning",
      });
      const learning = platformApi.createModulePlatform("general-learning", {
        challengeId: kept.challengeId,
      });
      await learning.storage.put({
        challengeId: kept.challengeId,
        kind: "general-learning-notes",
        notes: [{ id: "n2", text: "Learning note", createdAt: "2026-01-01T00:00:00.000Z" }],
      });
    }, { repoPath: CORE.repo, platformPath: CORE.platform });

    await page.goto(`${APP_PATH}#/help`);
    await expect(page.getByRole("heading", { name: "Help" })).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download JSON export" }).click();
    const download = await downloadPromise;
    const exported = await page.evaluate(async (exportPath) => {
      const exportApi = await import(exportPath);
      return exportApi.buildLearniumExport();
    }, CORE.export);
    const payload = JSON.parse(exported.json);
    expect(download.suggestedFilename()).toMatch(/^learnium-local-export-.*\.json$/);

    expect(payload.schema.databaseSchemaVersion).toBe(4);
    expect(payload.schema.deviceId).toBeTruthy();
    expect(payload.stores.challenges.some((row) => row.title === "Keep export")).toBe(true);
    expect(payload.stores.glEntries.some((row) => row.data.notes[0].text === "Learning note")).toBe(
      true,
    );
    expect(payload.stores.tombstones.length).toBeGreaterThan(0);
    expect(payload.stores.changeJournal.length).toBeGreaterThan(0);
    expect(payload.stores.modules.length).toBeGreaterThan(0);
    expect(payload.relationships.some((row) => row.systemId === "general-learning")).toBe(true);

    const failed = await page.evaluate(async ({ dbPath, exportPath }) => {
      const dbApi = await import(dbPath);
      const exportApi = await import(exportPath);
      dbApi.closeLearniumDatabase();
      try {
        await exportApi.buildLearniumExport();
        return { ok: true };
      } catch (error) {
        return { ok: false, code: error.code, message: error.message };
      }
    }, { dbPath: CORE.db, exportPath: CORE.export });
    expect(failed.ok).toBe(false);
  });

  test("compatible version + 1 declared store upgrade preserves existing data", async ({ page }) => {
    await resetAndOpen(page);
    await createChallengeThroughUi(page, { title: "Upgrade keep", systemId: "chess" });
    await addNote(page, "Survive declared store");
    const before = await readDatabaseSnapshot(page);

    const upgraded = await page.evaluate(async ({ schemaPath }) => {
      const dbApi = await import("/Learnium/src/core/database/learnium-db.js");
      const schema = await import(schemaPath);
      dbApi.closeLearniumDatabase();

      await new Promise((resolve, reject) => {
        const request = indexedDB.open("learnium-local", 5);
        request.onupgradeneeded = (event) => {
          schema.upgradeLearniumSchema(request.result, request.transaction, event.oldVersion, [
            { name: "declaredEntries" },
          ]);
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          request.result.close();
          resolve();
        };
      });

      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("learnium-local");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const storeNames = [...db.objectStoreNames];
      const challenges = await new Promise((resolve, reject) => {
        const tx = db.transaction("challenges", "readonly");
        const request = tx.objectStore("challenges").getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const chessEntries = await new Promise((resolve, reject) => {
        const tx = db.transaction("chessEntries", "readonly");
        const request = tx.objectStore("chessEntries").getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      db.close();
      return { version: 5, storeNames, challenges, chessEntries };
    }, { schemaPath: CORE.schema });

    expect(upgraded.storeNames).toContain("declaredEntries");
    expect(upgraded.storeNames).toContain("chessEntries");
    expect(upgraded.storeNames).toContain("glEntries");
    expect(upgraded.challenges[0].title).toBe("Upgrade keep");
    expect(upgraded.chessEntries[0].data.notes[0].text).toBe("Survive declared store");
    expect(before.stores.challenges.rows[0].challengeId).toBe(upgraded.challenges[0].challengeId);
  });

  test("full regression keeps notes, cascade delete, isolation, and previewer memory", async ({ page }) => {
    await resetAndOpen(page);
    await createChallengeThroughUi(page, { title: "Regression chess", systemId: "chess" });
    await addNote(page, "Persistent regression note");
    await page.reload();
    await expect(page.locator("#module-root").getByText("Persistent regression note")).toBeVisible();

    const isolation = await page.evaluate(async (platformPath) => {
      const snapshot = await new Promise((resolve, reject) => {
        const request = indexedDB.open("learnium-local");
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("challenges", "readonly");
          const getAll = tx.objectStore("challenges").getAll();
          getAll.onsuccess = () => {
            db.close();
            resolve(getAll.result);
          };
          getAll.onerror = () => reject(getAll.error);
        };
        request.onerror = () => reject(request.error);
      });
      const challengeId = snapshot[0].challengeId;
      const platformApi = await import(platformPath);
      const chess = platformApi.createModulePlatform("chess", { challengeId });
      const learning = platformApi.createModulePlatform("general-learning", {
        challengeId: "other-challenge",
      });
      const listed = await chess.storage.list();
      let forbidden = false;
      try {
        await learning.storage.get(challengeId);
      } catch (error) {
        forbidden = error.code === "STORAGE_FORBIDDEN";
      }
      return { listed: listed.length, forbidden };
    }, CORE.platform);
    expect(isolation.listed).toBeGreaterThan(0);
    expect(isolation.forbidden).toBe(true);

    await page.locator("#platform-root").getByRole("button", { name: "Delete" }).click();
    await expect(page.locator("#delete-challenge-copy")).toContainText(
      "specialised learning records",
    );
    await page.getByRole("button", { name: "Delete challenge" }).click();
    await expect(page.getByRole("heading", { name: "Challenges" })).toBeVisible();
    const afterDelete = await readDatabaseSnapshot(page);
    expect(afterDelete.stores.challenges.rows).toEqual([]);
    expect(afterDelete.stores.chessEntries.rows).toEqual([]);

    await page.goto(`${APP_PATH}#/previewer`);
    await page.locator("#platform-root").getByRole("button", { name: /Chess/ }).click();
    await page.getByRole("button", { name: "Load module", exact: true }).click();
    await expect(page.locator("#module-root").getByRole("button", { name: "Add note" })).toBeVisible();
    await addNote(page, "Previewer regression note");
    const afterPreview = await readDatabaseSnapshot(page);
    expect(afterPreview.stores.chessEntries.rows).toEqual([]);
  });
});
