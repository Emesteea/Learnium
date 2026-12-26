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

async function installFakeGis(page, { fail = null } = {}) {
  await page.evaluate(async (failMode) => {
    const auth = await import("/Learnium/src/core/drive/google-auth.js");
    const adapter = await import("/Learnium/src/core/drive/drive-adapter.js");
    const calls = [];
    const gis = {
      initTokenClient(config) {
        return {
          requestAccessToken(override = {}) {
            calls.push({ prompt: override.prompt ?? "" });
            if (failMode === "interaction") {
              config.error_callback({
                type: "popup_failed_to_open",
                message: "Google requires reconnection.",
              });
              return;
            }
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
    };
    auth.setGoogleAuthRuntimeForTests({
      isConfigured: () => true,
      getClientId: () => "public-client.apps.googleusercontent.com",
      loadGis: async () => gis,
      getGis: () => gis,
    });
    adapter.setDriveAdapterRuntimeForTests({
      fetch: async (_url, options) => ({
        ok: true,
        status: 200,
        headers: { get: () => null },
        async json() {
          return { files: [] };
        },
        async text() {
          return "";
        },
      }),
    });
    window.__learniumGisCalls = calls;
  }, fail);
}

test.describe("Phase 5 GIS reauthorisation", () => {
  test("successful mocked reauth restores Connected without storing a token", async ({
    page,
  }) => {
    await resetAndOpen(page);
    await installFakeGis(page);

    const result = await page.evaluate(async () => {
      const connection = await import("/Learnium/src/core/drive/drive-connection.js");
      const auth = await import("/Learnium/src/core/drive/google-auth.js");
      const cursors = await import("/Learnium/src/core/sync/sync-cursors.js");
      await connection.connectDrive();
      auth.resetGoogleAuthForTests();
      connection.resetDriveConnectionForTests();
      const gis = {
        initTokenClient(config) {
          return {
            requestAccessToken(override = {}) {
              window.__learniumGisCalls.push({ prompt: override.prompt ?? "" });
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
      };
      auth.setGoogleAuthRuntimeForTests({
        isConfigured: () => true,
        getClientId: () => "public-client.apps.googleusercontent.com",
        loadGis: async () => gis,
        getGis: () => gis,
      });
      await cursors.writeSyncCursors({ driveSessionWanted: true, joinedDataset: true });
      const restored = await connection.restoreDriveConnection();
      const snapshot = JSON.stringify({
        local: { ...localStorage },
        session: { ...sessionStorage },
      });
      return {
        status: restored.status,
        connected: restored.connected,
        token: auth.getAccessToken(),
        tokenInWebStorage: snapshot.includes("playwright-memory-token"),
        prompts: window.__learniumGisCalls.map((call) => call.prompt),
      };
    });

    expect(result.connected).toBe(true);
    expect(result.status).toBe("connected");
    expect(result.token).toBe("playwright-memory-token");
    expect(result.tokenInWebStorage).toBe(false);
    expect(result.prompts).toContain("none");

    await page.goto(`${APP_PATH}#/settings`);
    await expect(page.locator("[data-drive-status]")).toHaveText("Connected");

    const snapshot = await readDatabaseSnapshot(page);
    expect(JSON.stringify(snapshot)).not.toContain("playwright-memory-token");
  });

  test("failed mocked reauth shows Reconnect required and keeps local saves working", async ({
    page,
  }) => {
    await resetAndOpen(page);
    await installFakeGis(page, { fail: "interaction" });

    const result = await page.evaluate(async () => {
      const connection = await import("/Learnium/src/core/drive/drive-connection.js");
      const auth = await import("/Learnium/src/core/drive/google-auth.js");
      const cursors = await import("/Learnium/src/core/sync/sync-cursors.js");
      await cursors.writeSyncCursors({ driveSessionWanted: true });
      const restored = await connection.restoreDriveConnection();
      return {
        status: restored.status,
        connected: restored.connected,
        token: auth.getAccessToken(),
      };
    });

    expect(result.connected).toBe(false);
    expect(result.status).toBe("reconnect-required");
    expect(result.token).toBe(null);

    await page.goto(`${APP_PATH}#/settings`);
    await expect(page.locator("[data-drive-status]")).toHaveText("Reconnect required");
    await expect(page.locator("[data-drive-reauth-note]")).toContainText(
      "Google requires reconnection",
    );
    await expect(page.getByRole("button", { name: "Reconnect", exact: true })).toBeEnabled();

    await page.goto(`${APP_PATH}#/challenges/new`);
    await page.getByLabel("Title").fill("Reauth local save");
    await page.getByLabel("Module").selectOption("chess");
    await page.getByRole("button", { name: "Create Challenge" }).click();
    await expect(
      page.locator("#platform-root").getByRole("heading", { name: "Reauth local save" }),
    ).toBeVisible();
  });

  test("explicit disconnect does not restore Drive on the next reauth attempt", async ({
    page,
  }) => {
    await resetAndOpen(page);
    await installFakeGis(page);

    const result = await page.evaluate(async () => {
      const connection = await import("/Learnium/src/core/drive/drive-connection.js");
      const auth = await import("/Learnium/src/core/drive/google-auth.js");
      await connection.connectDrive();
      const disconnected = await connection.disconnectDrive();
      const restored = await connection.restoreDriveConnection();
      return {
        disconnectStatus: disconnected.status,
        restoreStatus: restored.status,
        connected: restored.connected,
        token: auth.getAccessToken(),
      };
    });

    expect(result.disconnectStatus).toBe("disconnected-by-user");
    expect(result.connected).toBe(false);
    expect(result.token).toBe(null);
    expect(result.restoreStatus).toBe("disconnected-by-user");
  });
});
