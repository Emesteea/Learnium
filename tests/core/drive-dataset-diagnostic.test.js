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
  EXPECTED_DATASET_ID,
  resetDriveDiagnosticForTests,
  runDriveDatasetDiagnostic,
} from "../../src/core/sync/drive-dataset-diagnostic.js";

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

async function buildDatasetFiles(overrides = {}) {
  const snapshotPayload = {
    format: "learnium-drive-snapshot",
    datasetId: EXPECTED_DATASET_ID,
    schemaVersion: 4,
    createdAt: "2026-12-26T00:00:00.000Z",
    createdByDeviceId: DEVICE_ID,
    journalHeads: { [DEVICE_ID]: 0 },
    stores: { challenges: [], modules: [], settings: [], chessEntries: [], glEntries: [], tombstones: [] },
    ...overrides.snapshot,
  };
  const snapshotText = overrides.snapshotText ?? stableJson(snapshotPayload);
  const snapshotHash = await sha256Hex(snapshotText);

  const tombstonePayload = {
    format: "learnium-drive-tombstones",
    datasetId: EXPECTED_DATASET_ID,
    schemaVersion: 4,
    deviceId: DEVICE_ID,
    packId: "pack-initial",
    createdAt: "2026-12-26T00:00:00.000Z",
    tombstones: [],
    ...overrides.tombstones,
  };
  const tombstoneText = overrides.tombstoneText ?? stableJson(tombstonePayload);
  const tombstoneHash = await sha256Hex(tombstoneText);

  const devicePayload = {
    format: "learnium-drive-device",
    datasetId: EXPECTED_DATASET_ID,
    schemaVersion: 4,
    deviceId: DEVICE_ID,
    lastJournalSeq: 0,
    lastSeenAt: "2026-12-26T00:00:00.000Z",
    appVersion: "1.0.0",
    ...overrides.device,
  };
  const deviceText = overrides.deviceText ?? stableJson(devicePayload);
  const deviceHash = await sha256Hex(deviceText);

  const identityPayload = {
    format: "learnium-drive-dataset",
    datasetId: EXPECTED_DATASET_ID,
    schemaVersion: 4,
    createdAt: "2026-12-26T00:00:00.000Z",
    createdByDeviceId: DEVICE_ID,
    initialSnapshotId: SNAPSHOT_ID,
    initialSnapshotSha256: snapshotHash,
    ...overrides.identity,
  };
  const identityText = overrides.identityText ?? stableJson(identityPayload);
  const identityHash = await sha256Hex(identityText);

  const files = [
    {
      id: "id-identity",
      name: `dataset/${EXPECTED_DATASET_ID}.json`,
      appProperties: {
        learniumApp: "learnium",
        learniumKind: "dataset",
        datasetId: EXPECTED_DATASET_ID,
        schemaVersion: "4",
        contentSha256: overrides.identityHash ?? identityHash,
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
        contentSha256: overrides.deviceHash ?? deviceHash,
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
        contentSha256: overrides.tombstoneHash ?? tombstoneHash,
      },
      content: tombstoneText,
    },
  ];

  return files.filter((file) => !(overrides.omit || []).includes(file.appProperties.learniumKind));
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
  return { writes, store };
}

function categoryStatus(report, name) {
  return report.categories.find((item) => item.name === name)?.status;
}

afterEach(() => {
  resetGoogleAuthForTests();
  resetDriveAdapterForTests();
  resetDriveDiagnosticForTests();
});

describe("Drive dataset diagnostic", () => {
  it("passes a complete read-only dataset and records no writes", async () => {
    await connectMemoryToken();
    const files = await buildDatasetFiles();
    const fake = installFakeDrive(files);
    const report = await runDriveDatasetDiagnostic();

    assert.equal(report.overall, "PASS");
    assert.equal(categoryStatus(report, "Authentication"), "PASS");
    assert.equal(categoryStatus(report, "Dataset discovery"), "PASS");
    assert.equal(categoryStatus(report, "File integrity"), "PASS");
    assert.equal(categoryStatus(report, "Schema validation"), "PASS");
    assert.equal(report.localRemote.status, "NOT TESTED");
    assert.equal(fake.writes.length, 0);
    assert.equal(JSON.stringify(report).includes("memory-token"), false);
  });

  it("fails when required files are missing", async () => {
    await connectMemoryToken();
    const files = await buildDatasetFiles({ omit: ["snapshot", "tombstones"] });
    installFakeDrive(files);
    const report = await runDriveDatasetDiagnostic();

    assert.equal(report.overall, "FAIL");
    assert.equal(categoryStatus(report, "Dataset discovery"), "FAIL");
    assert.match(report.categories.find((item) => item.name === "Dataset discovery").explanations.join(" "), /not found/);
  });

  it("fails when a downloaded hash does not match", async () => {
    await connectMemoryToken();
    const files = await buildDatasetFiles({ snapshotHash: "deadbeef" });
    installFakeDrive(files);
    const report = await runDriveDatasetDiagnostic();

    assert.equal(report.overall, "FAIL");
    assert.equal(categoryStatus(report, "File integrity"), "FAIL");
    assert.match(
      report.categories.find((item) => item.name === "File integrity").explanations.join(" "),
      /does not match/,
    );
  });

  it("fails when a payload is malformed", async () => {
    await connectMemoryToken();
    const files = await buildDatasetFiles({ identityText: "{not-json" });
    const identity = files.find((file) => file.appProperties.learniumKind === "dataset");
    identity.appProperties.contentSha256 = await sha256Hex("{not-json");
    installFakeDrive(files);
    const report = await runDriveDatasetDiagnostic();

    assert.equal(report.overall, "FAIL");
    assert.equal(categoryStatus(report, "Schema validation"), "FAIL");
    assert.match(
      report.categories.find((item) => item.name === "Schema validation").explanations.join(" "),
      /JSON|payload|invalid/i,
    );
  });

  it("fails when schemaVersion is not 4", async () => {
    await connectMemoryToken();
    const files = await buildDatasetFiles({
      snapshot: { schemaVersion: 3 },
    });
    installFakeDrive(files);
    const report = await runDriveDatasetDiagnostic();

    assert.equal(report.overall, "FAIL");
    assert.equal(categoryStatus(report, "Schema validation"), "FAIL");
    assert.match(
      report.categories.find((item) => item.name === "Schema validation").explanations.join(" "),
      /schemaVersion/,
    );
  });

  it("blocks when Drive is not connected", async () => {
    const report = await runDriveDatasetDiagnostic();
    assert.equal(report.overall, "BLOCKED");
    assert.equal(categoryStatus(report, "Authentication"), "BLOCKED");
    assert.equal(categoryStatus(report, "Dataset discovery"), "NOT TESTED");
    assert.match(
      report.categories.find((item) => item.name === "Authentication").explanations.join(" "),
      /not connected|token/i,
    );
  });

  it("blocks and stops when authorisation expires during download", async () => {
    await connectMemoryToken();
    const files = await buildDatasetFiles();
    const fake = installFakeDrive(files, { expireOnDownload: true });
    const report = await runDriveDatasetDiagnostic();

    assert.equal(report.overall, "BLOCKED");
    assert.equal(categoryStatus(report, "Authentication"), "BLOCKED");
    assert.equal(fake.writes.length, 0);
    assert.match(
      report.categories.find((item) => item.name === "Authentication").explanations.join(" "),
      /expired/i,
    );
  });
});
