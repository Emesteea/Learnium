import { expect, test } from "@playwright/test";
import {
  APP_PATH,
  deleteLearniumDatabase,
  openApp,
  readDatabaseSnapshot,
} from "./idb-helpers.js";

const EXPECTED_DATASET_ID = "2616f6fe-c93b-438c-ac18-24b55c531949";
const DEVICE_ID = "device-owner";
const SNAPSHOT_ID = "snap-owner";

async function resetAndOpen(page) {
  await deleteLearniumDatabase(page);
  await openApp(page);
  await expect(page.locator("#storage-error")).toHaveCount(0);
}

async function sha256Hex(page, text) {
  return page.evaluate(async (value) => {
    const bytes = new TextEncoder().encode(value);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }, text);
}

async function hashedFile(page, { id, name, kind, payload, extraProps = {} }) {
  const text = `${JSON.stringify(payload)}\n`;
  return {
    id,
    name,
    appProperties: {
      learniumApp: "learnium",
      learniumKind: kind,
      datasetId: EXPECTED_DATASET_ID,
      schemaVersion: "4",
      contentSha256: await sha256Hex(page, text),
      ...extraProps,
    },
    content: text,
  };
}

async function installFakeDrive(page, files = []) {
  await page.evaluate(async (seedFiles) => {
    const auth = await import("/Learnium/src/core/drive/google-auth.js");
    const adapter = await import("/Learnium/src/core/drive/drive-adapter.js");
    const store = {
      files: new Map(seedFiles.map((file) => [file.id, file])),
      writes: [],
      methods: [],
    };
    window.__learniumFakeDrive = store;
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
      fetch: async (url, options = {}) => {
        const href = String(url);
        const method = options.method || "GET";
        store.methods.push(method);
        const json = (status, body) => {
          const text = typeof body === "string" ? body : JSON.stringify(body);
          return {
            ok: status >= 200 && status < 300,
            status,
            headers: { get: () => null },
            async json() {
              return typeof body === "string" ? JSON.parse(body) : body;
            },
            async text() {
              return text;
            },
            async arrayBuffer() {
              return new TextEncoder().encode(text).buffer;
            },
          };
        };
        if (method !== "GET") {
          store.writes.push({ href, method });
          return json(405, { error: "write forbidden" });
        }
        if (href.includes("/drive/v3/files?") && !href.includes("/files/")) {
          return json(200, {
            files: [...store.files.values()].map(({ content, ...metadata }) => metadata),
          });
        }
        if (href.includes("alt=media")) {
          const id = decodeURIComponent(href.split("/files/")[1].split("?")[0]);
          const file = store.files.get(id);
          if (!file) return json(404, { error: "missing" });
          return json(200, file.content);
        }
        if (href.includes("/drive/v3/files/")) {
          const id = decodeURIComponent(href.split("/files/")[1].split("?")[0]);
          const file = store.files.get(id);
          if (!file) return json(404, { error: "missing" });
          const { content, ...metadata } = file;
          return json(200, metadata);
        }
        return json(404, { error: href });
      },
    });
  }, files);
}

test.describe("Local vs remote dataset consistency", () => {
  test("Settings shows the comparison and blocks when Drive is disconnected", async ({ page }) => {
    await resetAndOpen(page);
    await page.goto(`${APP_PATH}#/settings`);
    await expect(page.getByRole("heading", { name: "Local vs Remote Dataset Consistency" })).toBeVisible();
    await page.getByRole("button", { name: "Compare local and remote" }).click();
    await expect(page.locator("[data-consistency-status]")).toHaveAttribute(
      "data-consistency-status",
      "BLOCKED",
    );
  });

  test("identical reconstructed state passes and writes nothing", async ({ page }) => {
    await resetAndOpen(page);
    const local = await readDatabaseSnapshot(page);
    const snapshot = await hashedFile(page, {
      id: SNAPSHOT_ID,
      name: `snapshots/${EXPECTED_DATASET_ID}-initial.json`,
      kind: "snapshot",
      payload: {
        format: "learnium-drive-snapshot",
        datasetId: EXPECTED_DATASET_ID,
        schemaVersion: 4,
        createdAt: "2026-12-26T00:00:00.000Z",
        createdByDeviceId: DEVICE_ID,
        journalHeads: { [DEVICE_ID]: 0 },
        stores: {
          challenges: local.stores.challenges.rows,
          modules: local.stores.modules.rows,
          settings: local.stores.settings.rows,
          chessEntries: local.stores.chessEntries.rows,
          glEntries: local.stores.glEntries.rows,
          tombstones: local.stores.tombstones.rows,
        },
      },
    });
    const identity = await hashedFile(page, {
      id: "id-identity",
      name: `dataset/${EXPECTED_DATASET_ID}.json`,
      kind: "dataset",
      payload: {
        format: "learnium-drive-dataset",
        datasetId: EXPECTED_DATASET_ID,
        schemaVersion: 4,
        createdAt: "2026-12-26T00:00:00.000Z",
        createdByDeviceId: DEVICE_ID,
        initialSnapshotId: SNAPSHOT_ID,
        initialSnapshotSha256: snapshot.appProperties.contentSha256,
      },
    });
    await installFakeDrive(page, [identity, snapshot]);
    await page.evaluate(async (datasetId) => {
      const auth = await import("/Learnium/src/core/drive/google-auth.js");
      const cursors = await import("/Learnium/src/core/sync/sync-cursors.js");
      await auth.connectGoogleDrive();
      await cursors.writeSyncCursors({
        datasetId,
        joinedDataset: true,
        journalSeq: 0,
      });
    }, EXPECTED_DATASET_ID);

    const before = await readDatabaseSnapshot(page);
    await page.goto(`${APP_PATH}#/settings`);
    await page.getByRole("button", { name: "Compare local and remote" }).click();
    await expect(page.locator("[data-consistency-status]")).toHaveAttribute(
      "data-consistency-status",
      "PASS",
    );
    await expect(page.locator("[data-consistency-text]")).not.toContainText("playwright-memory-token");
    const after = await readDatabaseSnapshot(page);
    expect(after.stores.challenges.rows).toEqual(before.stores.challenges.rows);
    expect(after.stores.syncMeta.rows).toEqual(before.stores.syncMeta.rows);
    const remote = await page.evaluate(() => ({
      writes: window.__learniumFakeDrive.writes,
      methods: [...new Set(window.__learniumFakeDrive.methods)],
    }));
    expect(remote.writes).toEqual([]);
    expect(remote.methods).toEqual(["GET"]);
  });
});
