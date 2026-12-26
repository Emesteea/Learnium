import { expect, test } from "@playwright/test";
import {
  APP_PATH,
  deleteLearniumDatabase,
  openApp,
  readDatabaseSnapshot,
  seedVersion2Database,
} from "./idb-helpers.js";

const CORE = {
  db: "/Learnium/src/core/database/learnium-db.js",
  repo: "/Learnium/src/core/database/challenge-repository.js",
  platform: "/Learnium/src/core/modules/platform-services.js",
  records: "/Learnium/src/core/database/module-record-repository.js",
  schema: "/Learnium/src/core/database/schema.js",
  idb: "/Learnium/src/core/database/idb.js",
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

async function addNote(page, text) {
  const moduleRoot = page.locator("#module-root");
  await moduleRoot.getByLabel("Note", { exact: true }).fill(text);
  await moduleRoot.getByRole("button", { name: "Add note" }).click();
  await expect(moduleRoot.getByText(text)).toBeVisible();
}

test.describe("Phase 4 Batch 2 IndexedDB", () => {
  test("upgrades version 2 to 3 and preserves platform data", async ({ page }) => {
    await seedVersion2Database(page, {
      challenges: [
        {
          challengeId: "keep-v2",
          title: "Version 2 challenge",
          systemId: "chess",
          status: "active",
          revision: 2,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-02T00:00:00.000Z",
          description: "Keep me",
        },
        {
          challengeId: "unknown-v2",
          title: "Unknown module challenge",
          systemId: "legacy-notebook",
          status: "completed",
          revision: 1,
          createdAt: "2026-01-03T00:00:00.000Z",
          updatedAt: "2026-01-03T00:00:00.000Z",
        },
      ],
      extras: {
        journalSeq: 4,
        journal: {
          journalId: "journal-v2",
          seq: 4,
          recordedAt: "2026-01-02T00:00:00.000Z",
          deviceId: "device-v2",
          operation: "update",
          entityType: "challenge",
          entityId: "keep-v2",
          challengeId: "keep-v2",
          systemId: "chess",
          storeName: "challenges",
          revision: 2,
          payload: { challengeId: "keep-v2", title: "Version 2 challenge" },
        },
        tombstone: {
          tombstoneId: "tombstone-v2",
          entityType: "challenge",
          entityId: "deleted-v2",
          challengeId: "deleted-v2",
          systemId: "chess",
          deletedAt: "2026-01-04T00:00:00.000Z",
          deletedRevision: 1,
        },
        setting: { key: "theme", value: "light" },
      },
    });

    await openApp(page);
    const snapshot = await readDatabaseSnapshot(page);
    const schemaVersion = snapshot.stores.syncMeta.rows.find(
      (row) => row.key === "databaseSchemaVersion",
    );

    expect(snapshot.version).toBe(4);
    expect(schemaVersion.value).toBe(4);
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
    expect(snapshot.stores.chessEntries.indexNames.sort()).toEqual(
      ["byChallengeId", "byChallengeKind", "byChallengeUpdated"].sort(),
    );
    expect(snapshot.stores.glEntries.indexNames.sort()).toEqual(
      ["byChallengeId", "byChallengeKind", "byChallengeUpdated"].sort(),
    );
    expect(snapshot.stores.challenges.rows).toHaveLength(2);
    expect(snapshot.stores.challenges.rows.find((row) => row.challengeId === "keep-v2")).toMatchObject({
      title: "Version 2 challenge",
      revision: 2,
      description: "Keep me",
    });
    expect(snapshot.stores.challenges.rows.find((row) => row.challengeId === "unknown-v2")).toMatchObject({
      systemId: "legacy-notebook",
      title: "Unknown module challenge",
    });
    expect(snapshot.stores.changeJournal.rows.some((row) => row.journalId === "journal-v2")).toBe(true);
    expect(snapshot.stores.tombstones.rows.some((row) => row.tombstoneId === "tombstone-v2")).toBe(true);
    expect(snapshot.stores.settings.rows).toEqual([{ key: "theme", value: "light" }]);
    expect(snapshot.stores.syncMeta.rows.find((row) => row.key === "deviceId").value).toBe("device-v2");
  });

  test("persists notes across reload and keeps challenge isolation", async ({ page }) => {
    await resetAndOpen(page);
    await createChallengeThroughUi(page, { title: "Chess notes A", systemId: "chess" });
    await addNote(page, "Persist this chess note");
    const firstId = (await readDatabaseSnapshot(page)).stores.challenges.rows[0].challengeId;

    await createChallengeThroughUi(page, { title: "Chess notes B", systemId: "chess" });
    await addNote(page, "Second challenge note");

    await page.reload();
    await page.goto(`${APP_PATH}#/challenge/${firstId}`);
    await expect(page.locator("#module-root").getByText("Persist this chess note")).toBeVisible();
    await expect(page.locator("#module-root").getByText("Second challenge note")).toHaveCount(0);

    const snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.stores.chessEntries.rows.length).toBeGreaterThanOrEqual(2);
    expect(snapshot.stores.glEntries.rows).toEqual([]);
  });

  test("production storage isolates modules, challenges, and previewer ids", async ({ page }) => {
    await resetAndOpen(page);
    await createChallengeThroughUi(page, { title: "Chess A", systemId: "chess" });
    await addNote(page, "Chess A note");
    await createChallengeThroughUi(page, { title: "Chess B", systemId: "chess" });
    await addNote(page, "Chess B note");
    await createChallengeThroughUi(page, { title: "Learning A", systemId: "general-learning" });
    await addNote(page, "Learning A note");

    const snapshot = await readDatabaseSnapshot(page);
    const chessA = snapshot.stores.challenges.rows.find((row) => row.title === "Chess A");
    const chessB = snapshot.stores.challenges.rows.find((row) => row.title === "Chess B");
    const learningA = snapshot.stores.challenges.rows.find((row) => row.title === "Learning A");

    const result = await page.evaluate(
      async ({ platformPath, chessAId, chessBId, learningAId }) => {
        const platformApi = await import(platformPath);
        const chess = platformApi.createModulePlatform("chess", { challengeId: chessAId });
        const learning = platformApi.createModulePlatform("general-learning", {
          challengeId: learningAId,
        });

        const listed = await chess.storage.list();
        const own = await chess.storage.get(chessAId);
        const attempts = {};

        async function capture(name, work) {
          try {
            attempts[name] = { ok: true, value: await work() };
          } catch (error) {
            attempts[name] = { ok: false, code: error.code };
          }
        }

        await capture("getOther", () => chess.storage.get(chessBId));
        await capture("putOther", () =>
          chess.storage.put({ challengeId: chessBId, kind: "chess-notes", notes: [] }),
        );
        await capture("deleteOther", () => chess.storage.delete(chessBId));
        await capture("getRecordOther", async () => {
          const other = platformApi.createModulePlatform("chess", { challengeId: chessBId });
          const records = await other.storage.listByChallenge(chessBId);
          return chess.storage.getRecord(records.records[0].recordId);
        });
        await capture("listByChallengeOther", () => chess.storage.listByChallenge(chessBId));
        await capture("chessReadsLearning", () => learning.storage.get(chessAId));
        await capture("previewerWrite", () =>
          chess.storage.put({
            challengeId: "previewer-test-chess",
            kind: "chess-notes",
            notes: [],
          }),
        );

        const extra = await chess.storage.putRecord({
          challengeId: chessAId,
          kind: "chess-session",
          data: { cursor: 1 },
        });
        const listedByChallenge = await chess.storage.listByChallenge(chessAId);
        const compatibilityOnly = await chess.storage.list();

        return {
          listedIds: listed.map((row) => row.challengeId).sort(),
          ownNotes: own.notes.map((note) => note.text),
          attempts,
          extraKind: extra.kind,
          listByChallengeKinds: listedByChallenge.records.map((row) => row.kind).sort(),
          compatibilityKinds: compatibilityOnly.map((row) => row.kind).sort(),
        };
      },
      {
        platformPath: CORE.platform,
        chessAId: chessA.challengeId,
        chessBId: chessB.challengeId,
        learningAId: learningA.challengeId,
      },
    );

    expect(result.listedIds).toEqual([chessA.challengeId, chessB.challengeId].sort());
    expect(result.ownNotes).toEqual(["Chess A note"]);
    expect(result.attempts.getOther).toMatchObject({ ok: false, code: "STORAGE_FORBIDDEN" });
    expect(result.attempts.putOther).toMatchObject({ ok: false, code: "STORAGE_FORBIDDEN" });
    expect(result.attempts.deleteOther).toMatchObject({ ok: false, code: "STORAGE_FORBIDDEN" });
    expect(result.attempts.getRecordOther).toMatchObject({ ok: false, code: "STORAGE_FORBIDDEN" });
    expect(result.attempts.listByChallengeOther).toMatchObject({ ok: false, code: "STORAGE_FORBIDDEN" });
    expect(result.attempts.chessReadsLearning.ok).toBe(false);
    expect(result.attempts.previewerWrite.ok).toBe(false);
    expect(result.extraKind).toBe("chess-session");
    expect(result.listByChallengeKinds).toEqual(["chess-notes", "chess-session"]);
    expect(result.compatibilityKinds.every((kind) => kind === "chess-notes")).toBe(true);

    await page.goto(`${APP_PATH}#/previewer`);
    await page.locator("#platform-root").getByRole("button", { name: /Chess/ }).click();
    await page.getByRole("button", { name: "Load module", exact: true }).click();
    await expect(page.locator("#module-root").getByRole("button", { name: "Add note" })).toBeVisible();
    await addNote(page, "Previewer only note");
    const afterPreview = await readDatabaseSnapshot(page);
    expect(
      afterPreview.stores.chessEntries.rows.some((row) =>
        String(row.challengeId).startsWith("previewer-test-"),
      ),
    ).toBe(false);
  });

  test("cascade delete removes module rows, journals, and tombstones", async ({ page }) => {
    await resetAndOpen(page);
    await createChallengeThroughUi(page, { title: "Delete me", systemId: "chess" });
    await addNote(page, "Gone with challenge");
    await createChallengeThroughUi(page, { title: "Keep me", systemId: "chess" });
    await addNote(page, "Stay with other challenge");

    await page.goto(`${APP_PATH}#/challenges`);
    await page.locator("#platform-root .challenge-link").filter({ hasText: "Delete me" }).click();
    await expect(page.locator("#platform-root").getByRole("button", { name: "Delete" })).toBeVisible();
    await page.locator("#platform-root").getByRole("button", { name: "Delete" }).click();
    await expect(page.locator("#delete-challenge-copy")).toContainText(
      "specialised learning records",
    );
    await page.getByRole("button", { name: "Delete challenge" }).click();
    await expect(page.getByRole("heading", { name: "Challenges" })).toBeVisible();
    await expect(page.getByText("Keep me")).toBeVisible();
    await expect(page.getByText("Delete me")).toHaveCount(0);

    const snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.stores.challenges.rows.map((row) => row.title)).toEqual(["Keep me"]);
    expect(snapshot.stores.chessEntries.rows).toHaveLength(1);
    expect(snapshot.stores.chessEntries.rows[0].data.notes[0].text).toBe("Stay with other challenge");
    expect(snapshot.stores.tombstones.rows.some((row) => row.entityType === "challenge")).toBe(true);
    expect(snapshot.stores.tombstones.rows.some((row) => row.entityType === "module-record")).toBe(true);
    const challengeTombstone = snapshot.stores.tombstones.rows.find(
      (row) => row.entityType === "challenge",
    );
    const moduleTombstone = snapshot.stores.tombstones.rows.find(
      (row) => row.entityType === "module-record",
    );
    expect(challengeTombstone.entityId).toBe(moduleTombstone.entityId);
    expect(challengeTombstone.entityType).not.toBe(moduleTombstone.entityType);
    expect(snapshot.stores.changeJournal.rows.some((row) => row.operation === "delete" && row.entityType === "module-record")).toBe(true);
  });

  test("cascade abort and late writes leave deleted data unrestored", async ({ page }) => {
    await resetAndOpen(page);
    await createChallengeThroughUi(page, { title: "Abort cascade", systemId: "chess" });
    await addNote(page, "Abort note");
    const before = await readDatabaseSnapshot(page);
    const challenge = before.stores.challenges.rows[0];

    const aborted = await page.evaluate(
      async ({ dbPath, idbPath, schemaPath, challengeId }) => {
        const dbApi = await import(dbPath);
        const idb = await import(idbPath);
        const schema = await import(schemaPath);
        const db = dbApi.getLearniumDatabase();
        try {
          await idb.runTransaction(
            db,
            schema.cascadeDeleteStores("chess"),
            "readwrite",
            (ctx, helpers) => {
              helpers.request(ctx.store(schema.CHESS_ENTRIES_STORE).index("byChallengeId").getAll(challengeId), (rows) => {
                helpers.request(ctx.store(schema.CHESS_ENTRIES_STORE).delete(rows[0].recordId), () => {
                  helpers.fail(new Error("forced cascade abort"));
                });
              });
            },
          );
          return { aborted: false };
        } catch (error) {
          return { aborted: true, message: error.message };
        }
      },
      {
        dbPath: CORE.db,
        idbPath: CORE.idb,
        schemaPath: CORE.schema,
        challengeId: challenge.challengeId,
      },
    );

    expect(aborted.aborted).toBe(true);
    const afterAbort = await readDatabaseSnapshot(page);
    expect(afterAbort.stores.challenges.rows).toEqual(before.stores.challenges.rows);
    expect(afterAbort.stores.chessEntries.rows).toEqual(before.stores.chessEntries.rows);

    const late = await page.evaluate(
      async ({ repoPath, platformPath, challengeId }) => {
        const repo = await import(repoPath);
        const platformApi = await import(platformPath);
        await repo.deleteChallenge(challengeId);
        const platform = platformApi.createModulePlatform("chess", { challengeId });
        try {
          await platform.storage.put({
            challengeId,
            kind: "chess-notes",
            notes: [{ id: "late", text: "Should not return", createdAt: "2026-01-01T00:00:00.000Z" }],
          });
          return { ok: true };
        } catch (error) {
          return { ok: false, code: error.code };
        }
      },
      {
        repoPath: CORE.repo,
        platformPath: CORE.platform,
        challengeId: challenge.challengeId,
      },
    );

    expect(late.ok).toBe(false);
    const afterDelete = await readDatabaseSnapshot(page);
    expect(afterDelete.stores.challenges.rows).toHaveLength(0);
    expect(afterDelete.stores.chessEntries.rows).toHaveLength(0);
  });

  test("concurrent save cannot recreate a deleted challenge record", async ({ page }) => {
    await resetAndOpen(page);
    await createChallengeThroughUi(page, { title: "Race delete", systemId: "chess" });
    await addNote(page, "Race note");
    const challenge = (await readDatabaseSnapshot(page)).stores.challenges.rows[0];

    const result = await page.evaluate(
      async ({ repoPath, platformPath, challengeId }) => {
        const repo = await import(repoPath);
        const platformApi = await import(platformPath);
        const platform = platformApi.createModulePlatform("chess", { challengeId });
        const deletion = repo.deleteChallenge(challengeId);
        const save = platform.storage.put({
          challengeId,
          kind: "chess-notes",
          notes: [{ id: "race", text: "Late save", createdAt: "2026-01-01T00:00:00.000Z" }],
          revision: 1,
        });
        const settled = await Promise.allSettled([deletion, save]);
        return settled.map((entry) =>
          entry.status === "fulfilled"
            ? { ok: true }
            : { ok: false, code: entry.reason.code },
        );
      },
      {
        repoPath: CORE.repo,
        platformPath: CORE.platform,
        challengeId: challenge.challengeId,
      },
    );

    expect(result[0].ok).toBe(true);
    const snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.stores.challenges.rows).toHaveLength(0);
    expect(snapshot.stores.chessEntries.rows).toHaveLength(0);
  });

  test("unknown module challenges stay readable and are not discarded on upgrade", async ({
    page,
  }) => {
    await seedVersion2Database(page, {
      challenges: [
        {
          challengeId: "unknown-keep",
          title: "Unavailable notebook",
          systemId: "legacy-notebook",
          status: "active",
          revision: 1,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    });
    await openApp(page);
    await page.goto(`${APP_PATH}#/challenges`);
    await expect(page.getByText("Unavailable notebook")).toBeVisible();
    await page.locator("#platform-root .challenge-link").filter({ hasText: "Unavailable notebook" }).click();
    await expect(page.locator("#platform-root").getByRole("heading", { name: "Unavailable notebook" })).toBeVisible();
    const snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.stores.challenges.rows[0].systemId).toBe("legacy-notebook");
  });

  test("two tabs, versionchange, stale writes, blocked upgrade, and reload recovery", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const first = await context.newPage();
    await resetAndOpen(first);
    await createChallengeThroughUi(first, { title: "Shared tab challenge" });

    const second = await context.newPage();
    await openApp(second);
    const versions = await Promise.all(
      [first, second].map((page) =>
        page.evaluate(async (dbPath) => {
          const dbApi = await import(dbPath);
          return dbApi.getLearniumDatabase().version;
        }, CORE.db),
      ),
    );
    expect(versions).toEqual([4, 4]);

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
    const staleWrite = await first.evaluate(async (repoPath) => {
      const repo = await import(repoPath);
      try {
        await repo.createChallenge({ title: "Stale write", systemId: "chess" });
        return { ok: true };
      } catch (error) {
        return { ok: false, code: error.code };
      }
    }, CORE.repo);
    expect(staleWrite).toMatchObject({ ok: false, code: "STORAGE_STALE_CONNECTION" });

    await first.reload();
    await expect(first.locator("#storage-error")).toContainText("newer than this app");
    await context.close();
  });

  test("version 2 holder blocks the version 4 upgrade without data loss", async ({ browser }) => {
    const context = await browser.newContext();
    const holder = await context.newPage();
    await seedVersion2Database(holder, {
      challenges: [
        {
          challengeId: "blocked-v2",
          title: "Held version 2",
          systemId: "chess",
          status: "active",
          revision: 1,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    });
    await holder.evaluate(async () => {
      window.__heldLearniumDb = await new Promise((resolve, reject) => {
        const request = indexedDB.open("learnium-local", 2);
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
    await opener.reload();
    await expect(opener.locator("#storage-error")).toHaveCount(0);
    const snapshot = await readDatabaseSnapshot(opener);
    expect(snapshot.version).toBe(4);
    expect(snapshot.stores.challenges.rows[0].title).toBe("Held version 2");
    await context.close();
  });

  test("stale putRecord revision is rejected", async ({ page }) => {
    await resetAndOpen(page);
    await createChallengeThroughUi(page, { title: "Revisioned record", systemId: "chess" });
    const challenge = (await readDatabaseSnapshot(page)).stores.challenges.rows[0];

    const result = await page.evaluate(
      async ({ platformPath, challengeId }) => {
        const platformApi = await import(platformPath);
        const platform = platformApi.createModulePlatform("chess", { challengeId });
        const created = await platform.storage.putRecord({
          challengeId,
          kind: "chess-session",
          data: { step: 1 },
        });
        await platform.storage.putRecord({
          recordId: created.recordId,
          challengeId,
          kind: "chess-session",
          data: { step: 2 },
          revision: created.revision,
        });
        try {
          await platform.storage.putRecord({
            recordId: created.recordId,
            challengeId,
            kind: "chess-session",
            data: { step: 3 },
            revision: created.revision,
          });
          return { ok: true };
        } catch (error) {
          return { ok: false, code: error.code };
        }
      },
      { platformPath: CORE.platform, challengeId: challenge.challengeId },
    );

    expect(result).toMatchObject({ ok: false, code: "STORAGE_CONFLICT" });
  });
});
