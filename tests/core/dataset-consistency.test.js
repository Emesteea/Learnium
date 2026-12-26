import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  resetDriveAdapterForTests,
  setDriveAdapterRuntimeForTests,
} from "../../src/core/drive/drive-adapter.js";
import { DRIVE_APPDATA_SCOPE } from "../../src/core/drive/drive-config.js";
import {
  connectGoogleDrive,
  resetGoogleAuthForTests,
  setGoogleAuthRuntimeForTests,
} from "../../src/core/drive/google-auth.js";
import { sha256Hex, stableJson } from "../../src/core/sync/content-hash.js";
import {
  exportConsistencyReport,
  resetDatasetConsistencyForTests,
  runDatasetConsistencyComparison,
  setConsistencyLocalStateReaderForTests,
} from "../../src/core/sync/dataset-consistency.js";
import { EXPECTED_DATASET_ID } from "../../src/core/sync/drive-dataset-diagnostic.js";

const DEVICE_ID = "device-owner";
const SNAPSHOT_ID = "snap-owner";

function jsonResponse(status, body) {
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
}

function createFakeGis() {
  return {
    initTokenClient(config) {
      return {
        requestAccessToken() {
          config.callback({
            access_token: "memory-token",
            expires_in: 3600,
            scope: DRIVE_APPDATA_SCOPE,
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
}

async function connectMemoryToken() {
  const gis = createFakeGis();
  setGoogleAuthRuntimeForTests({
    isConfigured: () => true,
    getClientId: () => "public-client.apps.googleusercontent.com",
    loadGis: async () => gis,
    getGis: () => gis,
  });
  await connectGoogleDrive();
}

function challenge(id, title, revision = 1) {
  return {
    challengeId: id,
    title,
    systemId: "chess",
    status: "active",
    revision,
    description: "",
  };
}

async function hashedFile({ id, name, kind, payload, extraProps = {} }) {
  const text = stableJson(payload);
  return {
    id,
    name,
    appProperties: {
      learniumApp: "learnium",
      learniumKind: kind,
      datasetId: EXPECTED_DATASET_ID,
      schemaVersion: "4",
      contentSha256: await sha256Hex(text),
      ...extraProps,
    },
    content: text,
  };
}

async function buildRemote({ snapshotStores, journals = [], tombstones = [] } = {}) {
  const snapshotPayload = {
    format: "learnium-drive-snapshot",
    datasetId: EXPECTED_DATASET_ID,
    schemaVersion: 4,
    createdAt: "2026-12-26T00:00:00.000Z",
    createdByDeviceId: DEVICE_ID,
    journalHeads: { [DEVICE_ID]: 0 },
    stores: {
      challenges: [],
      modules: [],
      settings: [],
      chessEntries: [],
      glEntries: [],
      tombstones: [],
      ...snapshotStores,
    },
  };
  const snapshot = await hashedFile({
    id: SNAPSHOT_ID,
    name: `snapshots/${EXPECTED_DATASET_ID}-initial.json`,
    kind: "snapshot",
    payload: snapshotPayload,
  });
  const identity = await hashedFile({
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
  const files = [identity, snapshot];
  for (const journal of journals) {
    files.push(
      await hashedFile({
        id: journal.id,
        name: journal.name,
        kind: "journal",
        extraProps: { deviceId: DEVICE_ID },
        payload: journal.payload,
      }),
    );
  }
  for (const pack of tombstones) {
    files.push(
      await hashedFile({
        id: pack.id,
        name: pack.name,
        kind: "tombstones",
        extraProps: { deviceId: DEVICE_ID },
        payload: pack.payload,
      }),
    );
  }
  return files;
}

function installFakeDrive(files, { expireOnDownload = false } = {}) {
  const writes = [];
  const store = new Map(files.map((file) => [file.id, { ...file }]));
  setDriveAdapterRuntimeForTests({
    getAccessToken: () => "memory-token",
    fetch: async (url, options = {}) => {
      const href = String(url);
      const method = options.method || "GET";
      if (method !== "GET") {
        writes.push({ href, method });
        return jsonResponse(405, { error: "write forbidden" });
      }
      if (expireOnDownload && href.includes("alt=media")) {
        return jsonResponse(401, { error: "expired" });
      }
      if (href.includes("/drive/v3/files?") && !href.includes("/files/")) {
        return jsonResponse(200, {
          files: [...store.values()].map(({ content, ...metadata }) => metadata),
        });
      }
      if (href.includes("alt=media")) {
        const id = decodeURIComponent(href.split("/files/")[1].split("?")[0]);
        const file = store.get(id);
        if (!file) return jsonResponse(404, { error: "missing" });
        return jsonResponse(200, file.content);
      }
      if (href.includes("/drive/v3/files/")) {
        const id = decodeURIComponent(href.split("/files/")[1].split("?")[0]);
        const file = store.get(id);
        if (!file) return jsonResponse(404, { error: "missing" });
        const { content, ...metadata } = file;
        return jsonResponse(200, metadata);
      }
      return jsonResponse(404, { error: href });
    },
  });
  return { writes };
}

function localState(overrides = {}) {
  return {
    stores: {
      challenges: [],
      modules: [],
      settings: [],
      chessEntries: [],
      glEntries: [],
      tombstones: [],
      changeJournal: [],
      appliedRemote: [],
      ...overrides.stores,
    },
    cursors: {
      deviceId: DEVICE_ID,
      datasetId: EXPECTED_DATASET_ID,
      joinedDataset: true,
      journalSeq: 0,
      ...overrides.cursors,
    },
  };
}

afterEach(() => {
  resetGoogleAuthForTests();
  resetDriveAdapterForTests();
  resetDatasetConsistencyForTests();
});

describe("Local vs remote dataset consistency", () => {
  it("passes when local records match the reconstructed remote state", async () => {
    await connectMemoryToken();
    const files = await buildRemote({
      snapshotStores: { challenges: [challenge("c1", "Same title")] },
    });
    const fake = installFakeDrive(files);
    setConsistencyLocalStateReaderForTests(async () =>
      localState({ stores: { challenges: [challenge("c1", "Same title")] } }),
    );
    const report = await runDatasetConsistencyComparison();
    assert.equal(report.status, "PASS");
    assert.equal(fake.writes.length, 0);
    assert.equal(JSON.stringify(exportConsistencyReport(report)).includes("memory-token"), false);
    assert.equal(JSON.stringify(report).includes("Same title"), false);
  });

  it("reconstructs later journal packs instead of comparing only the initial snapshot", async () => {
    await connectMemoryToken();
    const created = challenge("c-later", "After snapshot");
    const files = await buildRemote({
      journals: [
        {
          id: "journal-1",
          name: `journal/${DEVICE_ID}-1-1.json`,
          payload: {
            format: "learnium-drive-journal",
            datasetId: EXPECTED_DATASET_ID,
            schemaVersion: 4,
            deviceId: DEVICE_ID,
            fromSeq: 1,
            toSeq: 1,
            createdAt: "2026-12-26T00:01:00.000Z",
            entries: [
              {
                journalId: "j1",
                seq: 1,
                deviceId: DEVICE_ID,
                operation: "create",
                entityType: "challenge",
                entityId: "c-later",
                revision: 1,
                payload: created,
              },
            ],
          },
        },
      ],
    });
    installFakeDrive(files);
    setConsistencyLocalStateReaderForTests(async () =>
      localState({
        stores: {
          challenges: [created],
          changeJournal: [
            {
              journalId: "j1",
              seq: 1,
              deviceId: DEVICE_ID,
              operation: "create",
              entityType: "challenge",
              entityId: "c-later",
              revision: 1,
            },
          ],
        },
        cursors: { journalSeq: 1 },
      }),
    );
    const report = await runDatasetConsistencyComparison();
    assert.equal(report.status, "PASS");
    assert.equal(report.reconstructedFrom.journalPacks, 1);
  });

  it("reports differences without calling them corruption", async () => {
    await connectMemoryToken();
    const files = await buildRemote({
      snapshotStores: { challenges: [challenge("c1", "Remote title")] },
    });
    installFakeDrive(files);
    setConsistencyLocalStateReaderForTests(async () =>
      localState({
        stores: { challenges: [challenge("c1", "Local title"), challenge("c-local", "Only local")] },
      }),
    );
    const report = await runDatasetConsistencyComparison();
    assert.equal(report.status, "DIFFERENCES FOUND");
    assert.equal(report.status === "DIFFERENCES FOUND", true);
    assert.equal(report.items.some((item) => item.classification === "Different"), true);
    assert.equal(report.items.some((item) => item.classification === "Local-only"), true);
  });

  it("reports deletion and tombstone differences", async () => {
    await connectMemoryToken();
    const files = await buildRemote({
      snapshotStores: { challenges: [challenge("c-del", "Gone remotely")] },
      tombstones: [
        {
          id: "tomb-later",
          name: `tombstones/${DEVICE_ID}-1.json`,
          payload: {
            format: "learnium-drive-tombstones",
            datasetId: EXPECTED_DATASET_ID,
            schemaVersion: 4,
            deviceId: DEVICE_ID,
            packId: "pack-1",
            createdAt: "2026-12-26T00:02:00.000Z",
            tombstones: [
              {
                entityType: "challenge",
                entityId: "c-del",
                deletedRevision: 1,
              },
            ],
          },
        },
      ],
    });
    installFakeDrive(files);
    setConsistencyLocalStateReaderForTests(async () =>
      localState({ stores: { challenges: [challenge("c-del", "Gone remotely")] } }),
    );
    const report = await runDatasetConsistencyComparison();
    assert.equal(report.status, "DIFFERENCES FOUND");
    assert.equal(
      report.items.some((item) => item.classification === "Deletion/tombstone differences"),
      true,
    );
  });

  it("blocks when journal history has a gap", async () => {
    await connectMemoryToken();
    const files = await buildRemote({
      journals: [
        {
          id: "journal-gap",
          name: `journal/${DEVICE_ID}-2-2.json`,
          payload: {
            format: "learnium-drive-journal",
            datasetId: EXPECTED_DATASET_ID,
            schemaVersion: 4,
            deviceId: DEVICE_ID,
            fromSeq: 2,
            toSeq: 2,
            entries: [
              {
                journalId: "j2",
                seq: 2,
                deviceId: DEVICE_ID,
                operation: "create",
                entityType: "challenge",
                entityId: "c-gap",
                revision: 1,
                payload: challenge("c-gap", "Gap"),
              },
            ],
          },
        },
      ],
    });
    installFakeDrive(files);
    setConsistencyLocalStateReaderForTests(async () => localState());
    const report = await runDatasetConsistencyComparison();
    assert.equal(report.status, "BLOCKED");
    assert.match(report.explanations.join(" "), /contiguous|gap|seq/i);
  });

  it("blocks when Drive is disconnected or authorisation expires", async () => {
    setConsistencyLocalStateReaderForTests(async () => localState());
    const disconnected = await runDatasetConsistencyComparison();
    assert.equal(disconnected.status, "BLOCKED");

    await connectMemoryToken();
    const files = await buildRemote();
    installFakeDrive(files, { expireOnDownload: true });
    const expired = await runDatasetConsistencyComparison();
    assert.equal(expired.status, "BLOCKED");
    assert.match(expired.explanations.join(" "), /expired/i);
  });

  it("blocks when the local database is unavailable or stale", async () => {
    await connectMemoryToken();
    installFakeDrive(await buildRemote());
    setConsistencyLocalStateReaderForTests(async () => {
      throw new Error("Learnium storage changed in another tab. Reload this page to continue.");
    });
    const report = await runDatasetConsistencyComparison();
    assert.equal(report.status, "BLOCKED");
    assert.match(report.explanations.join(" "), /stale|Reload/i);
  });
});
