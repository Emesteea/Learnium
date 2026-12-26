import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  createAppDataFile,
  generateAppDataIds,
  resetDriveAdapterForTests,
  setDriveAdapterRuntimeForTests,
} from "../../src/core/drive/drive-adapter.js";
import { LEARNIUM_DB_VERSION, SYNC_STORES } from "../../src/core/database/schema.js";
import { sha256Hex, stableJson } from "../../src/core/sync/content-hash.js";
import { classifyFirstConnection } from "../../src/core/sync/first-connection.js";
import { nextRetryAt, RETRY_DELAYS_MS } from "../../src/core/sync/outbox.js";
import { parseAndValidateRemoteFile } from "../../src/core/sync/validate-remote.js";

afterEach(() => {
  resetDriveAdapterForTests();
});

function jsonResponse(status, body, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        return headers[name] || headers[name.toLowerCase()] || null;
      },
    },
    async json() {
      return body;
    },
    async text() {
      return typeof body === "string" ? body : JSON.stringify(body);
    },
  };
}

describe("Phase 5 Batch 2 sync units", () => {
  it("keeps schema version 4 and the three sync stores", () => {
    assert.equal(LEARNIUM_DB_VERSION, 4);
    assert.deepEqual([...SYNC_STORES], ["syncOutbox", "syncConflicts", "appliedRemote"]);
  });

  it("classifies every first-connection case", () => {
    const identity = {
      id: "id-1",
      name: "dataset/ds-1.json",
      appProperties: {
        learniumApp: "learnium",
        learniumKind: "dataset",
        datasetId: "ds-1",
        contentSha256: "abc",
      },
    };
    const second = {
      ...identity,
      id: "id-2",
      appProperties: { ...identity.appProperties, datasetId: "ds-2" },
    };
    const snapshotOnly = {
      id: "snap",
      name: "snapshots/ds-1-initial.json",
      appProperties: { learniumApp: "learnium", learniumKind: "snapshot", datasetId: "ds-1" },
    };

    assert.equal(
      classifyFirstConnection({ localHasData: false, files: [] }).action,
      "publish-empty",
    );
    assert.equal(
      classifyFirstConnection({ localHasData: true, files: [] }).action,
      "publish-local",
    );
    assert.equal(
      classifyFirstConnection({ localHasData: false, files: [identity] }).action,
      "restore-remote",
    );
    assert.equal(
      classifyFirstConnection({ localHasData: true, files: [identity] }).action,
      "join-required",
    );
    assert.equal(
      classifyFirstConnection({ localHasData: true, files: [identity, second] }).action,
      "choose-dataset",
    );
    assert.equal(
      classifyFirstConnection({ localHasData: false, files: [snapshotOnly] }).action,
      "incomplete-remote",
    );
  });

  it("validates JSON, format, dataset id, schema, and SHA-256", async () => {
    const payload = {
      format: "learnium-drive-dataset",
      datasetId: "ds-1",
      schemaVersion: 4,
    };
    const text = stableJson(payload);
    const hash = await sha256Hex(text);

    const ok = await parseAndValidateRemoteFile({
      bytes: text,
      expectedSha256: hash,
      expectedFormat: "learnium-drive-dataset",
      datasetId: "ds-1",
    });
    assert.equal(ok.ok, true);

    const badHash = await parseAndValidateRemoteFile({
      bytes: text,
      expectedSha256: "00",
      expectedFormat: "learnium-drive-dataset",
      datasetId: "ds-1",
    });
    assert.equal(badHash.ok, false);

    const badJson = await parseAndValidateRemoteFile({
      bytes: "{",
      expectedSha256: await sha256Hex("{"),
      expectedFormat: "learnium-drive-dataset",
      datasetId: "ds-1",
    });
    assert.equal(badJson.ok, false);

    const badDataset = await parseAndValidateRemoteFile({
      bytes: text,
      expectedSha256: hash,
      expectedFormat: "learnium-drive-dataset",
      datasetId: "other",
    });
    assert.equal(badDataset.ok, false);
  });

  it("uses the required retry delays", () => {
    assert.deepEqual([...RETRY_DELAYS_MS], [2000, 8000, 30000, 120000, 600000]);
    const now = Date.parse("2026-12-26T00:00:00.000Z");
    assert.equal(nextRetryAt(1, now, () => 0), "2026-12-26T00:00:02.000Z");
    assert.equal(nextRetryAt(2, now, () => 0), "2026-12-26T00:00:08.000Z");
    assert.equal(nextRetryAt(5, now, () => 0), "2026-12-26T00:10:00.000Z");
    assert.equal(nextRetryAt(9, now, () => 0), "2026-12-26T00:10:00.000Z");
  });

  it("creates a Drive file with a pre-generated id and treats 409 as existing", async () => {
    const files = new Map();
    setDriveAdapterRuntimeForTests({
      getAccessToken: () => "memory-token",
      fetch: async (url, options = {}) => {
        const href = String(url);
        if (href.includes("generateIds")) {
          return jsonResponse(200, { ids: ["pre-1"] });
        }
        if (href.includes("uploadType=resumable") && options.method === "POST") {
          const metadata = JSON.parse(options.body);
          if (files.has(metadata.id)) {
            return jsonResponse(409, { error: "exists" });
          }
          return jsonResponse(200, {}, { Location: "https://upload.example/session-1" });
        }
        if (href === "https://upload.example/session-1" && options.method === "PUT") {
          files.set("pre-1", {
            id: "pre-1",
            content: options.body,
            appProperties: { contentSha256: "hash-1" },
          });
          return jsonResponse(200, { id: "pre-1", appProperties: { contentSha256: "hash-1" } });
        }
        if (href.includes("/files/pre-1") && !href.includes("alt=media")) {
          return jsonResponse(200, files.get("pre-1"));
        }
        return jsonResponse(404, { error: "missing" });
      },
    });

    const ids = await generateAppDataIds(1);
    assert.deepEqual(ids, ["pre-1"]);
    const created = await createAppDataFile({
      fileId: "pre-1",
      name: "snapshots/ds-1-initial.json",
      content: "{\"ok\":true}\n",
      kind: "snapshot",
      datasetId: "ds-1",
      deviceId: "device-1",
      contentSha256: "hash-1",
    });
    assert.equal(created.created, true);

    const conflict = await createAppDataFile({
      fileId: "pre-1",
      name: "snapshots/ds-1-initial.json",
      content: "{\"ok\":true}\n",
      kind: "snapshot",
      datasetId: "ds-1",
      deviceId: "device-1",
      contentSha256: "hash-1",
    });
    assert.equal(conflict.conflict, true);
  });
});
