import { expect, test } from "@playwright/test";
import {
  APP_PATH,
  deleteLearniumDatabase,
  openApp,
  readDatabaseSnapshot,
  seedVersion3Database,
} from "./idb-helpers.js";

async function resetAndOpen(page) {
  await deleteLearniumDatabase(page);
  await openApp(page);
  await expect(page.locator("#storage-error")).toHaveCount(0);
}

async function installFakeDrive(page, files = []) {
  await page.evaluate(async (seedFiles) => {
    const auth = await import("/Learnium/src/core/drive/google-auth.js");
    const adapter = await import("/Learnium/src/core/drive/drive-adapter.js");
    const store = {
      files: new Map(seedFiles.map((file) => [file.id, file])),
      sessions: new Map(),
      nextId: 1,
      failAfterCreates: null,
      creates: 0,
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
        const json = (status, body, headers = {}) => ({
          ok: status >= 200 && status < 300,
          status,
          headers: { get: (name) => headers[name] || headers[name.toLowerCase()] || null },
          async json() {
            return body;
          },
          async text() {
            return typeof body === "string" ? body : JSON.stringify(body);
          },
        });

        if (href.includes("/files/generateIds")) {
          const count = Number(new URL(href).searchParams.get("count") || "1");
          const ids = [];
          while (ids.length < count) {
            const id = `file-${store.nextId++}`;
            if (!store.files.has(id)) ids.push(id);
          }
          return json(200, { ids });
        }
        if (href.includes("/changes/startPageToken")) {
          return json(200, { startPageToken: "token-1" });
        }
        if (href.includes("/changes?")) {
          return json(200, { changes: [], newStartPageToken: "token-2" });
        }
        if (href.includes("/upload/drive/v3/files") && method === "POST") {
          const metadata = JSON.parse(options.body);
          if (store.files.has(metadata.id)) return json(409, { error: "exists" });
          const session = `https://upload.example/${metadata.id}`;
          store.sessions.set(session, metadata);
          return json(200, {}, { Location: session });
        }
        if (href.startsWith("https://upload.example/") && method === "PUT") {
          if (store.failAfterCreates != null && store.creates >= store.failAfterCreates) {
            return json(500, { error: "interrupted" });
          }
          const metadata = store.sessions.get(href);
          store.files.set(metadata.id, {
            ...metadata,
            content: options.body,
          });
          store.creates += 1;
          return json(200, metadata);
        }
        if (href.includes("alt=media")) {
          const id = decodeURIComponent(href.split("/files/")[1].split("?")[0]);
          const file = store.files.get(id);
          if (!file) return json(404, { error: "missing" });
          return json(200, file.content);
        }
        if (href.includes("/drive/v3/files/") && method === "GET") {
          const id = decodeURIComponent(href.split("/files/")[1].split("?")[0]);
          const file = store.files.get(id);
          if (!file) return json(404, { error: "missing" });
          const { content, ...metadata } = file;
          return json(200, metadata);
        }
        if (href.includes("/drive/v3/files?") && method === "GET") {
          return json(200, {
            files: [...store.files.values()].map(({ content, ...metadata }) => metadata),
          });
        }
        if (href.includes("/upload/drive/v3/files/") && method === "PATCH") {
          const id = decodeURIComponent(href.split("/files/")[1].split("?")[0]);
          const file = store.files.get(id);
          if (!file) return json(404, { error: "missing" });
          file.content = options.body;
          return json(200, file);
        }
        if (href.includes("/drive/v3/files/") && method === "PATCH") {
          const id = decodeURIComponent(href.split("/files/")[1].split("?")[0]);
          const file = store.files.get(id);
          const patch = JSON.parse(options.body);
          Object.assign(file, patch);
          return json(200, file);
        }
        return json(404, { error: href });
      },
    });
  }, files);
}

async function connectDrive(page) {
  await page.evaluate(async () => {
    const connection = await import("/Learnium/src/core/drive/drive-connection.js");
    await connection.connectDrive();
  });
}

async function captureRemoteFiles(page) {
  return page.evaluate(() => [...window.__learniumFakeDrive.files.values()]);
}

async function createChallenge(page, title) {
  await page.goto(`${APP_PATH}#/challenges/new`);
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Module").selectOption("chess");
  await page.getByRole("button", { name: "Create Challenge" }).click();
  await expect(page.locator("#platform-root").getByRole("heading", { name: title })).toBeVisible();
}

test.describe("Phase 5 Batch 2 sync", () => {
  test("version 3 data survives the version 4 upgrade and export includes sync stores", async ({
    page,
  }) => {
    await seedVersion3Database(page, {
      challenges: [
        {
          challengeId: "v3-keep",
          title: "Version 3 survivor",
          systemId: "chess",
          status: "active",
          revision: 1,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    });
    await openApp(page);
    const snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.version).toBe(4);
    expect(snapshot.stores.challenges.rows[0].title).toBe("Version 3 survivor");
    expect(snapshot.storeNames).toEqual(
      expect.arrayContaining(["syncOutbox", "syncConflicts", "appliedRemote"]),
    );

    const exported = await page.evaluate(async () => {
      const exportApi = await import("/Learnium/src/core/database/json-export.js");
      return exportApi.buildLearniumExport();
    });
    expect(exported.payload.stores.syncOutbox).toEqual([]);
    expect(exported.payload.stores.syncConflicts).toEqual([]);
    expect(exported.payload.stores.appliedRemote).toEqual([]);
  });

  test("empty local and empty remote publish a complete dataset", async ({ page }) => {
    await resetAndOpen(page);
    await installFakeDrive(page);
    await connectDrive(page);
    const remote = await page.evaluate(() =>
      [...window.__learniumFakeDrive.files.values()].map((file) => file.appProperties.learniumKind),
    );
    expect(remote.sort()).toEqual(["dataset", "device", "snapshot", "tombstones"].sort());
    const snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.stores.syncMeta.rows.find((row) => row.key === "joinedDataset").value).toBe(
      true,
    );
  });

  test("local-only first connection publishes without dropping local data", async ({ page }) => {
    await resetAndOpen(page);
    await createChallenge(page, "Local only challenge");
    await installFakeDrive(page);
    await connectDrive(page);
    const snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.stores.challenges.rows[0].title).toBe("Local only challenge");
    const kinds = await page.evaluate(() =>
      [...window.__learniumFakeDrive.files.values()].map((file) => file.appProperties.learniumKind),
    );
    expect(kinds).toContain("dataset");
  });

  test("remote-only first connection restores without inventing local rows first", async ({
    page,
  }) => {
    await resetAndOpen(page);
    await createChallenge(page, "Remote source challenge");
    await installFakeDrive(page);
    await connectDrive(page);
    const published = await captureRemoteFiles(page);

    await resetAndOpen(page);
    await installFakeDrive(page, published);
    await connectDrive(page);
    const snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.stores.challenges.rows.some((row) => row.title === "Remote source challenge")).toBe(
      true,
    );
  });

  test("both sides stop for Keep separate or Join without replacing", async ({ page }) => {
    await resetAndOpen(page);
    await createChallenge(page, "Remote both sides");
    await installFakeDrive(page);
    await connectDrive(page);
    const published = await captureRemoteFiles(page);

    await resetAndOpen(page);
    await createChallenge(page, "Local both sides");
    await installFakeDrive(page, published);
    await connectDrive(page);
    await page.goto(`${APP_PATH}#/settings`);
    await expect(page.locator("[data-join-required]")).toBeVisible();
    await expect(page.getByRole("button", { name: "Keep separate" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Join without replacing" })).toBeVisible();

    const before = await readDatabaseSnapshot(page);
    await page.getByRole("button", { name: "Keep separate" }).click();
    const afterKeep = await readDatabaseSnapshot(page);
    expect(afterKeep.stores.challenges.rows.map((row) => row.title)).toEqual(
      before.stores.challenges.rows.map((row) => row.title),
    );
    expect(afterKeep.stores.challenges.rows.some((row) => row.title === "Remote both sides")).toBe(
      false,
    );
  });

  test("join without replacing imports only non-colliding remote challenges", async ({ page }) => {
    await resetAndOpen(page);
    await createChallenge(page, "Remote join source");
    await installFakeDrive(page);
    await connectDrive(page);
    const published = await captureRemoteFiles(page);

    await resetAndOpen(page);
    await createChallenge(page, "Local join source");
    await installFakeDrive(page, published);
    await connectDrive(page);
    await page.goto(`${APP_PATH}#/settings`);
    await page.getByRole("button", { name: "Join without replacing" }).click();
    await expect(page.locator("[data-sync-status]")).toHaveText("idle");
    const snapshot = await readDatabaseSnapshot(page);
    const titles = snapshot.stores.challenges.rows.map((row) => row.title).sort();
    expect(titles).toEqual(["Local join source", "Remote join source"].sort());
  });

  test("multiple identities and incomplete remote stop safely", async ({ page }) => {
    await resetAndOpen(page);
    await installFakeDrive(page, [
      {
        id: "id-a",
        name: "dataset/a.json",
        appProperties: {
          learniumApp: "learnium",
          learniumKind: "dataset",
          datasetId: "ds-a",
          contentSha256: "aaa",
        },
        content: "{}",
      },
      {
        id: "id-b",
        name: "dataset/b.json",
        appProperties: {
          learniumApp: "learnium",
          learniumKind: "dataset",
          datasetId: "ds-b",
          contentSha256: "bbb",
        },
        content: "{}",
      },
    ]);
    await connectDrive(page);
    await page.goto(`${APP_PATH}#/settings`);
    await expect(page.locator("[data-choose-dataset]")).toBeVisible();

    await resetAndOpen(page);
    await createChallenge(page, "Keep local incomplete");
    await installFakeDrive(page, [
      {
        id: "snap-only",
        name: "snapshots/orphan.json",
        appProperties: {
          learniumApp: "learnium",
          learniumKind: "snapshot",
          datasetId: "ds-orphan",
          contentSha256: "ccc",
        },
        content: "{}",
      },
    ]);
    await connectDrive(page);
    const snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.stores.challenges.rows[0].title).toBe("Keep local incomplete");
    const kinds = await page.evaluate(() =>
      [...window.__learniumFakeDrive.files.values()].map((file) => file.appProperties.learniumKind),
    );
    expect(kinds).toEqual(["snapshot"]);
  });

  test("interrupted publish does not create an identity file", async ({ page }) => {
    await resetAndOpen(page);
    await installFakeDrive(page);
    await page.evaluate(() => {
      window.__learniumFakeDrive.failAfterCreates = 1;
    });
    await connectDrive(page);
    const kinds = await page.evaluate(() =>
      [...window.__learniumFakeDrive.files.values()].map((file) => file.appProperties.learniumKind),
    );
    expect(kinds).not.toContain("dataset");
    const snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.stores.syncOutbox.rows.length).toBeGreaterThan(0);
  });

  test("conflict visibility shows both payloads and local saves still work", async ({ page }) => {
    await resetAndOpen(page);
    await createChallenge(page, "Conflict local");
    await page.evaluate(async () => {
      const conflicts = await import("/Learnium/src/core/sync/conflicts.js");
      await conflicts.recordConflict({
        entityType: "challenge",
        entityId: "conflict-1",
        challengeId: "conflict-1",
        localRevision: 2,
        remoteRevision: 3,
        localDeviceId: "device-local",
        remoteDeviceId: "device-remote",
        localPayload: { title: "Conflict local" },
        remotePayload: { title: "Conflict remote" },
      });
    });
    await page.goto(`${APP_PATH}#/settings`);
    await expect(page.locator("[data-sync-conflict-count]")).toHaveText("1");
    await page.getByRole("button", { name: /challenge conflict-1/ }).click();
    await expect(page.locator("[data-conflict-local]")).toContainText("Conflict local");
    await expect(page.locator("[data-conflict-remote]")).toContainText("Conflict remote");
    await expect(page.getByRole("button", { name: "Keep local" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Keep remote" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Keep both" })).toBeVisible();

    await createChallenge(page, "Save during sync");
    const snapshot = await readDatabaseSnapshot(page);
    expect(snapshot.stores.challenges.rows.some((row) => row.title === "Save during sync")).toBe(
      true,
    );
    expect(JSON.stringify(snapshot)).not.toContain("playwright-memory-token");
  });
});
