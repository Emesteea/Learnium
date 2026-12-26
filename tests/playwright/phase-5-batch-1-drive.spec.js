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

test.describe("Phase 5 Batch 1 Drive foundation", () => {
  test("Settings shows Drive foundation without blocking local saves or export", async ({
    page,
  }) => {
    await resetAndOpen(page);
    await page.goto(`${APP_PATH}#/settings`);
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.locator("[data-drive-status]")).toBeVisible();
    await expect(page.getByRole("button", { name: "Connect", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Disconnect", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Reconnect", exact: true })).toBeVisible();
    await expect(page.getByText("Drive sync is not available yet.")).toBeVisible();
    await expect(page.getByRole("button", { name: /upload|download learning|resolve conflict/i })).toHaveCount(0);

    const status = await page.locator("[data-drive-status]").textContent();
    if (status === "Configuration missing") {
      await expect(page.locator("[data-drive-config-missing]")).toBeVisible();
      await expect(page.getByRole("button", { name: "Connect", exact: true })).toBeDisabled();
    }

    await page.goto(`${APP_PATH}#/challenges/new`);
    await page.getByLabel("Title").fill("Drive foundation local save");
    await page.getByLabel("Module").selectOption("chess");
    await page.getByRole("button", { name: "Create Challenge" }).click();
    await expect(
      page.locator("#platform-root").getByRole("heading", { name: "Drive foundation local save" }),
    ).toBeVisible();

    const snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.version).toBe(3);
    expect(snapshot.storeNames).not.toContain("syncOutbox");
    expect(snapshot.storeNames).not.toContain("syncConflicts");
    expect(snapshot.storeNames).not.toContain("appliedRemote");
    expect(snapshot.stores.challenges.rows[0].title).toBe("Drive foundation local save");

    await page.goto(`${APP_PATH}#/help`);
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download JSON export" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^learnium-local-export-/);
  });

  test("read-only adapter and in-memory token stay off IndexedDB", async ({ page }) => {
    await resetAndOpen(page);

    const result = await page.evaluate(async () => {
      const auth = await import("/Learnium/src/core/drive/google-auth.js");
      const adapter = await import("/Learnium/src/core/drive/drive-adapter.js");
      const connection = await import("/Learnium/src/core/drive/drive-connection.js");
      const methods = [];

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
        fetch: async (_url, options) => {
          methods.push(options.method);
          return {
            ok: true,
            status: 200,
            async json() {
              return {
                files: [
                  {
                    id: "dataset-file",
                    name: "dataset/dataset-live.json",
                    appProperties: {
                      learniumApp: "learnium",
                      learniumKind: "dataset",
                      datasetId: "dataset-live",
                    },
                  },
                ],
              };
            },
          };
        },
      });

      const connected = await connection.connectDrive();
      const tokenInStorage = JSON.stringify({
        local: { ...localStorage },
        session: { ...sessionStorage },
      }).includes("playwright-memory-token");
      await connection.disconnectDrive();
      auth.resetGoogleAuthForTests();
      adapter.resetDriveAdapterForTests();
      connection.resetDriveConnectionForTests();

      return {
        connected: connected.connected,
        datasetId: connected.dataset.datasets[0]?.datasetId,
        methods,
        tokenInStorage,
        tokenAfterDisconnect: auth.getAccessToken(),
      };
    });

    expect(result.connected).toBe(true);
    expect(result.datasetId).toBe("dataset-live");
    expect(result.methods.every((method) => method === "GET")).toBe(true);
    expect(result.tokenInStorage).toBe(false);
    expect(result.tokenAfterDisconnect).toBe(null);

    const snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.version).toBe(3);
    expect(JSON.stringify(snapshot)).not.toContain("playwright-memory-token");
  });
});
