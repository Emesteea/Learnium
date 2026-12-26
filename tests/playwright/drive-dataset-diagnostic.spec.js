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

async function buildDatasetFiles(page, overrides = {}) {
  const snapshotPayload = {
    format: "learnium-drive-snapshot",
    datasetId: EXPECTED_DATASET_ID,
    schemaVersion: overrides.schemaVersion ?? 4,
    createdAt: "2026-12-26T00:00:00.000Z",
    createdByDeviceId: DEVICE_ID,
    journalHeads: { [DEVICE_ID]: 0 },
    stores: {
      challenges: [{ challengeId: "remote-1", title: "Remote secret title" }],
      modules: [],
      settings: [],
      chessEntries: [],
      glEntries: [],
      tombstones: [],
    },
  };
  const snapshotText = `${JSON.stringify(snapshotPayload)}\n`;
  const snapshotHash = await sha256Hex(page, snapshotText);
  const tombstoneText = `${JSON.stringify({
    format: "learnium-drive-tombstones",
    datasetId: EXPECTED_DATASET_ID,
    schemaVersion: 4,
    deviceId: DEVICE_ID,
    packId: "pack-initial",
    createdAt: "2026-12-26T00:00:00.000Z",
    tombstones: [],
  })}\n`;
  const deviceText = `${JSON.stringify({
    format: "learnium-drive-device",
    datasetId: EXPECTED_DATASET_ID,
    schemaVersion: 4,
    deviceId: DEVICE_ID,
    lastJournalSeq: 0,
    lastSeenAt: "2026-12-26T00:00:00.000Z",
    appVersion: "1.0.0",
  })}\n`;
  const identityText =
    overrides.identityText ??
    `${JSON.stringify({
      format: "learnium-drive-dataset",
      datasetId: EXPECTED_DATASET_ID,
      schemaVersion: 4,
      createdAt: "2026-12-26T00:00:00.000Z",
      createdByDeviceId: DEVICE_ID,
      initialSnapshotId: SNAPSHOT_ID,
      initialSnapshotSha256: snapshotHash,
    })}\n`;

  const files = [
    {
      id: "id-identity",
      name: `dataset/${EXPECTED_DATASET_ID}.json`,
      appProperties: {
        learniumApp: "learnium",
        learniumKind: "dataset",
        datasetId: EXPECTED_DATASET_ID,
        schemaVersion: "4",
        contentSha256: await sha256Hex(page, identityText),
      },
      content: identityText,
    },
    {
      id: SNAPSHOT_ID,
      name: `snapshots/${EXPECTED_DATASET_ID}-initial.json`,
      appProperties: {
        learniumApp: "learnium",
        learniumKind: "snapshot",
        datasetId: EXPECTED_DATASET_ID,
        schemaVersion: "4",
        contentSha256: overrides.snapshotHash ?? snapshotHash,
      },
      content: snapshotText,
    },
    {
      id: "id-device",
      name: `devices/${DEVICE_ID}.json`,
      appProperties: {
        learniumApp: "learnium",
        learniumKind: "device",
        datasetId: EXPECTED_DATASET_ID,
        deviceId: DEVICE_ID,
        schemaVersion: "4",
        contentSha256: await sha256Hex(page, deviceText),
      },
      content: deviceText,
    },
    {
      id: "id-tombstones",
      name: `tombstones/${DEVICE_ID}-initial.json`,
      appProperties: {
        learniumApp: "learnium",
        learniumKind: "tombstones",
        datasetId: EXPECTED_DATASET_ID,
        deviceId: DEVICE_ID,
        schemaVersion: "4",
        contentSha256: await sha256Hex(page, tombstoneText),
      },
      content: tombstoneText,
    },
  ];

  return files.filter((file) => !(overrides.omit || []).includes(file.appProperties.learniumKind));
}

async function installFakeDrive(page, files = [], { expireOnDownload = false } = {}) {
  await page.evaluate(
    async ({ seedFiles, expire }) => {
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
          if (expire && href.includes("alt=media")) {
            return json(401, { error: "expired" });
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
    },
    { seedFiles: files, expire: expireOnDownload },
  );
}

async function connectMemoryToken(page) {
  await page.evaluate(async () => {
    const auth = await import("/Learnium/src/core/drive/google-auth.js");
    await auth.connectGoogleDrive();
  });
}

test.describe("Drive dataset diagnostic", () => {
  test("Settings shows the diagnostic and blocks when Drive is disconnected", async ({ page }) => {
    await resetAndOpen(page);
    await page.goto(`${APP_PATH}#/settings`);
    await expect(
      page.getByRole("heading", { name: "Google Drive Dataset Verification (Diagnostic)" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Start verification" }).click();
    await expect(page.locator("[data-drive-diagnostic-overall]")).toHaveAttribute(
      "data-drive-diagnostic-overall",
      "BLOCKED",
    );
    await expect(page.locator('[data-drive-diagnostic-category="Authentication"]')).toHaveText(
      "BLOCKED",
    );
  });

  test("successful diagnostic does not write local or remote data", async ({ page }) => {
    await resetAndOpen(page);
    await page.goto(`${APP_PATH}#/challenges/new`);
    await page.getByLabel("Title").fill("Diagnostic local save");
    await page.getByLabel("Module").selectOption("chess");
    await page.getByRole("button", { name: "Create Challenge" }).click();
    await expect(
      page.locator("#platform-root").getByRole("heading", { name: "Diagnostic local save" }),
    ).toBeVisible();

    const files = await buildDatasetFiles(page);
    await installFakeDrive(page, files);
    await connectMemoryToken(page);
    const before = await readDatabaseSnapshot(page);
    await page.goto(`${APP_PATH}#/settings`);
    await page.getByRole("button", { name: "Start verification" }).click();
    await expect(page.locator("[data-drive-diagnostic-overall]")).toHaveAttribute(
      "data-drive-diagnostic-overall",
      "PASS",
    );
    await expect(page.locator("[data-drive-diagnostic-text]")).not.toContainText("Remote secret title");
    await expect(page.locator("[data-drive-diagnostic-text]")).not.toContainText(
      "playwright-memory-token",
    );
    await expect(page.locator("[data-drive-diagnostic-text]")).toContainText("NOT TESTED");

    const after = await readDatabaseSnapshot(page);
    expect(after.stores.challenges.rows).toEqual(before.stores.challenges.rows);
    expect(after.stores.syncOutbox.rows).toEqual(before.stores.syncOutbox.rows);
    expect(after.stores.changeJournal.rows).toEqual(before.stores.changeJournal.rows);
    expect(after.stores.tombstones.rows).toEqual(before.stores.tombstones.rows);
    expect(after.stores.syncMeta.rows).toEqual(before.stores.syncMeta.rows);
    const remote = await page.evaluate(() => ({
      writes: window.__learniumFakeDrive.writes,
      kinds: [...window.__learniumFakeDrive.files.values()].map(
        (file) => file.appProperties.learniumKind,
      ),
      methods: [...new Set(window.__learniumFakeDrive.methods)],
    }));
    expect(remote.writes).toEqual([]);
    expect(remote.kinds.sort()).toEqual(["dataset", "device", "snapshot", "tombstones"].sort());
    expect(remote.methods).toEqual(["GET"]);
  });

  test("missing files, bad hashes, malformed payloads, schema mismatch, and expired auth fail closed", async ({
    page,
  }) => {
    await resetAndOpen(page);

    let files = await buildDatasetFiles(page, { omit: ["device"] });
    await installFakeDrive(page, files);
    await connectMemoryToken(page);
    await page.goto(`${APP_PATH}#/settings`);
    await page.getByRole("button", { name: "Start verification" }).click();
    await expect(page.locator("[data-drive-diagnostic-overall]")).toHaveAttribute(
      "data-drive-diagnostic-overall",
      "FAIL",
    );

    files = await buildDatasetFiles(page, { snapshotHash: "00" });
    await installFakeDrive(page, files);
    await connectMemoryToken(page);
    await page.goto(`${APP_PATH}#/settings`);
    await page.getByRole("button", { name: "Start verification" }).click();
    await expect(page.locator('[data-drive-diagnostic-category="File integrity"]')).toHaveText("FAIL");

    files = await buildDatasetFiles(page, { identityText: "{bad" });
    files[0].appProperties.contentSha256 = await sha256Hex(page, "{bad");
    await installFakeDrive(page, files);
    await connectMemoryToken(page);
    await page.goto(`${APP_PATH}#/settings`);
    await page.getByRole("button", { name: "Start verification" }).click();
    await expect(page.locator('[data-drive-diagnostic-category="Schema validation"]')).toHaveText(
      "FAIL",
    );

    files = await buildDatasetFiles(page, { schemaVersion: 3 });
    await installFakeDrive(page, files);
    await connectMemoryToken(page);
    await page.goto(`${APP_PATH}#/settings`);
    await page.getByRole("button", { name: "Start verification" }).click();
    await expect(page.locator('[data-drive-diagnostic-category="Schema validation"]')).toHaveText(
      "FAIL",
    );

    files = await buildDatasetFiles(page);
    await installFakeDrive(page, files, { expireOnDownload: true });
    await connectMemoryToken(page);
    await page.goto(`${APP_PATH}#/settings`);
    await page.getByRole("button", { name: "Start verification" }).click();
    await expect(page.locator("[data-drive-diagnostic-overall]")).toHaveAttribute(
      "data-drive-diagnostic-overall",
      "BLOCKED",
    );
  });
});
