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

async function createChallenge(page, title) {
  await page.goto(`${APP_PATH}#/challenges/new`);
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Module").selectOption("chess");
  await page.getByRole("button", { name: "Create Challenge" }).click();
  await expect(page.locator("#platform-root").getByRole("heading", { name: title })).toBeVisible();
}

async function seedChallengeConflict(page, { localTitle, remoteTitle, tombstoned = false }) {
  return page.evaluate(
    async ({ localTitle, remoteTitle, tombstoned }) => {
      const repo = await import("/Learnium/src/core/database/challenge-repository.js");
      const conflicts = await import("/Learnium/src/core/sync/conflicts.js");
      const challenges = await repo.listChallenges();
      const local = challenges.find((row) => row.title === localTitle);
      if (tombstoned) {
        await repo.deleteChallenge(local.challengeId, { revision: local.revision });
      }
      const stored = await conflicts.recordConflict({
        entityType: "challenge",
        entityId: local.challengeId,
        challengeId: local.challengeId,
        localRevision: local.revision,
        remoteRevision: (local.revision || 1) + 1,
        localDeviceId: "device-local",
        remoteDeviceId: "device-remote",
        localPayload: tombstoned ? null : { ...local, title: localTitle },
        remotePayload: {
          ...local,
          title: remoteTitle,
          revision: (local.revision || 1) + 1,
        },
        localTombstone: tombstoned
          ? {
              entityType: "challenge",
              entityId: local.challengeId,
              deletedRevision: local.revision,
            }
          : null,
      });
      return { challengeId: local.challengeId, conflictId: stored.conflictId };
    },
    { localTitle, remoteTitle, tombstoned },
  );
}

test.describe("Phase 5 Batch 3 recovery and conflicts", () => {
  test("Keep local leaves the live challenge and keeps both payloads", async ({ page }) => {
    await resetAndOpen(page);
    await createChallenge(page, "Local title");
    const seeded = await seedChallengeConflict(page, {
      localTitle: "Local title",
      remoteTitle: "Remote title",
    });
    await page.goto(`${APP_PATH}#/settings`);
    await page.getByRole("button", { name: new RegExp(seeded.challengeId) }).click();
    await page.getByRole("button", { name: "Keep local" }).click();
    await expect(page.locator("[data-sync-conflict-count]")).toHaveText("0");
    const snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.stores.challenges.rows.find((row) => row.challengeId === seeded.challengeId).title).toBe(
      "Local title",
    );
    const conflict = snapshot.stores.syncConflicts.rows[0];
    expect(conflict.status).toBe("resolved");
    expect(conflict.localPayload.title).toBe("Local title");
    expect(conflict.remotePayload.title).toBe("Remote title");
  });

  test("Keep remote writes a new local revision for update versus update", async ({ page }) => {
    await resetAndOpen(page);
    await createChallenge(page, "Local update");
    const seeded = await seedChallengeConflict(page, {
      localTitle: "Local update",
      remoteTitle: "Remote update",
    });
    await page.goto(`${APP_PATH}#/settings`);
    await page.getByRole("button", { name: new RegExp(seeded.challengeId) }).click();
    await page.getByRole("button", { name: "Keep remote" }).click();
    await expect(page.locator("[data-sync-conflict-count]")).toHaveText("0");
    const snapshot = await readDatabaseSnapshot(page);
    const live = snapshot.stores.challenges.rows.find((row) => row.challengeId === seeded.challengeId);
    expect(live.title).toBe("Remote update");
    expect(snapshot.stores.syncConflicts.rows[0].remotePayload.title).toBe("Remote update");
    expect(snapshot.stores.syncConflicts.rows[0].localPayload.title).toBe("Local update");
  });

  test("Keep both copies the remote payload under a new id", async ({ page }) => {
    await resetAndOpen(page);
    await createChallenge(page, "Local both");
    const seeded = await seedChallengeConflict(page, {
      localTitle: "Local both",
      remoteTitle: "Remote both",
    });
    await page.goto(`${APP_PATH}#/settings`);
    await page.getByRole("button", { name: new RegExp(seeded.challengeId) }).click();
    await page.getByRole("button", { name: "Keep both" }).click();
    await expect(page.locator("[data-sync-conflict-count]")).toHaveText("0");
    const first = await readDatabaseSnapshot(page);
    expect(first.stores.challenges.rows.some((row) => row.title === "Local both")).toBe(true);
    expect(first.stores.challenges.rows.some((row) => row.title === "Remote both")).toBe(true);
    await page.evaluate(async (conflictId) => {
      const conflicts = await import("/Learnium/src/core/sync/conflicts.js");
      await conflicts.resolveConflict(conflictId, "kept-both");
    }, first.stores.syncConflicts.rows[0].conflictId);
    const second = await readDatabaseSnapshot(page);
    expect(second.stores.challenges.rows.filter((row) => row.title === "Remote both")).toHaveLength(1);
  });

  test("Keep remote after a local delete uses a new id and leaves the tombstone", async ({
    page,
  }) => {
    await resetAndOpen(page);
    await createChallenge(page, "Deleted local");
    const seeded = await seedChallengeConflict(page, {
      localTitle: "Deleted local",
      remoteTitle: "Remote after delete",
      tombstoned: true,
    });
    await page.goto(`${APP_PATH}#/settings`);
    await page.getByRole("button", { name: new RegExp(seeded.challengeId) }).click();
    await page.getByRole("button", { name: "Keep remote" }).click();
    await expect(page.locator("[data-sync-conflict-count]")).toHaveText("0");
    const snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.stores.challenges.rows.some((row) => row.challengeId === seeded.challengeId)).toBe(
      false,
    );
    expect(snapshot.stores.challenges.rows.some((row) => row.title === "Remote after delete")).toBe(
      true,
    );
    expect(
      snapshot.stores.tombstones.rows.some(
        (row) => row.entityType === "challenge" && row.entityId === seeded.challengeId,
      ),
    ).toBe(true);
  });

  test("quota errors do not block local saves or export and tokens stay out of storage", async ({
    page,
  }) => {
    await resetAndOpen(page);
    await page.evaluate(async () => {
      const auth = await import("/Learnium/src/core/drive/google-auth.js");
      const adapter = await import("/Learnium/src/core/drive/drive-adapter.js");
      auth.setGoogleAuthRuntimeForTests({
        isConfigured: () => true,
        getClientId: () => "public-client.apps.googleusercontent.com",
        loadGis: async () => ({
          initTokenClient(config) {
            return {
              requestAccessToken() {
                config.callback({
                  access_token: "playwright-memory-token",
                  expires_in: 3600,
                  scope: "https://www.googleapis.com/auth/drive.appdata",
                });
              },
            };
          },
          hasGrantedAllScopes() {
            return true;
          },
          revoke(_token, done) {
            done?.();
          },
        }),
        getGis: () => null,
      });
      adapter.setDriveAdapterRuntimeForTests({
        getAccessToken: () => "playwright-memory-token",
        fetch: async () => ({
          ok: false,
          status: 403,
          headers: { get: () => null },
          async json() {
            return { error: { errors: [{ reason: "quotaExceeded" }] } };
          },
          async text() {
            return "quota";
          },
        }),
      });
      const connection = await import("/Learnium/src/core/drive/drive-connection.js");
      try {
        await connection.connectDrive();
      } catch {
        // Quota must not stop local use.
      }
    });
    await createChallenge(page, "Saved during quota");
    const exported = await page.evaluate(async () => {
      const exportApi = await import("/Learnium/src/core/database/json-export.js");
      return exportApi.buildLearniumExport();
    });
    expect(exported.payload.stores.challenges.some((row) => row.title === "Saved during quota")).toBe(
      true,
    );
    expect(JSON.stringify(exported)).not.toContain("playwright-memory-token");
    const snapshot = await readDatabaseSnapshot(page);
    expect(JSON.stringify(snapshot)).not.toContain("playwright-memory-token");
  });
});
