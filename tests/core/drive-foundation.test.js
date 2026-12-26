import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  getFileMetadata,
  inspectLearniumAppData,
  listAppDataFiles,
  recogniseDatasetIdentity,
  rejectDriveWrite,
  resetDriveAdapterForTests,
  setDriveAdapterRuntimeForTests,
} from "../../src/core/drive/drive-adapter.js";
import {
  DRIVE_APPDATA_SCOPE,
  GIS_SCRIPT_URL,
  isDriveConfigured,
  readGoogleClientId,
} from "../../src/core/drive/drive-config.js";
import { DRIVE_ERROR_CODES } from "../../src/core/drive/drive-errors.js";
import {
  connectDrive,
  disconnectDrive,
  getDriveConnectionState,
  reconnectDrive,
  resetDriveConnectionForTests,
} from "../../src/core/drive/drive-connection.js";
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  getAccessToken,
  getGoogleAuthStatus,
  resetGoogleAuthForTests,
  setGoogleAuthRuntimeForTests,
} from "../../src/core/drive/google-auth.js";
import { LEARNIUM_DB_VERSION } from "../../src/core/database/schema.js";

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
  };
}

function createFakeGis({ token = "memory-token", expiresIn = 3600, grantScope = true } = {}) {
  const calls = [];
  return {
    calls,
    initTokenClient(config) {
      calls.push({ type: "init", scope: config.scope, clientId: config.client_id });
      return {
        requestAccessToken() {
          calls.push({ type: "request" });
          config.callback({
            access_token: token,
            expires_in: expiresIn,
            scope: DRIVE_APPDATA_SCOPE,
          });
        },
      };
    },
    hasGrantedAllScopes() {
      return grantScope;
    },
    revoke(accessToken, done) {
      calls.push({ type: "revoke", accessToken });
      done?.();
    },
  };
}

afterEach(() => {
  resetGoogleAuthForTests();
  resetDriveAdapterForTests();
  resetDriveConnectionForTests();
});

describe("Phase 5 Batch 1 Drive foundation", () => {
  it("reads a public client ID from config and treats a missing ID as unconfigured", () => {
    assert.equal(readGoogleClientId({}), "");
    assert.equal(isDriveConfigured({}), false);
    assert.equal(
      readGoogleClientId({ VITE_GOOGLE_CLIENT_ID: " public-client.apps.googleusercontent.com " }),
      "public-client.apps.googleusercontent.com",
    );
    assert.equal(DRIVE_APPDATA_SCOPE, "https://www.googleapis.com/auth/drive.appdata");
    assert.equal(GIS_SCRIPT_URL, "https://accounts.google.com/gsi/client");
    assert.equal(LEARNIUM_DB_VERSION, 4);
  });

  it("keeps the access token in memory and clears it on disconnect", async () => {
    const gis = createFakeGis();
    setGoogleAuthRuntimeForTests({
      isConfigured: () => true,
      getClientId: () => "public-client.apps.googleusercontent.com",
      loadGis: async () => gis,
      getGis: () => gis,
    });

    await connectGoogleDrive();
    assert.equal(getAccessToken(), "memory-token");
    assert.equal(getGoogleAuthStatus().connected, true);
    assert.equal(getGoogleAuthStatus().scope, DRIVE_APPDATA_SCOPE);
    assert.equal(gis.calls[0].scope, DRIVE_APPDATA_SCOPE);

    await disconnectGoogleDrive();
    assert.equal(getAccessToken(), null);
    assert.equal(getGoogleAuthStatus().connected, false);
    assert.equal(getGoogleAuthStatus().status, "disconnected-by-user");
    assert.equal(gis.calls.some((call) => call.type === "revoke"), true);
  });

  it("treats an expired token as disconnected", async () => {
    let now = 1_000;
    const gis = createFakeGis({ expiresIn: 3600 });
    setGoogleAuthRuntimeForTests({
      isConfigured: () => true,
      getClientId: () => "public-client.apps.googleusercontent.com",
      loadGis: async () => gis,
      getGis: () => gis,
      now: () => now,
    });

    await connectGoogleDrive();
    now = 1_000 + 3600 * 1000;
    assert.equal(getAccessToken(), null);
    assert.equal(getGoogleAuthStatus().connected, false);
    assert.equal(getGoogleAuthStatus().status, "reconnect-required");
  });

  it("lists appDataFolder metadata and recognises a dataset identity file", async () => {
    const requests = [];
    setDriveAdapterRuntimeForTests({
      getAccessToken: () => "memory-token",
      fetch: async (url, options) => {
        requests.push({ url, method: options.method });
        if (String(url).includes("/files/dataset-file")) {
          return jsonResponse(200, {
            id: "dataset-file",
            name: "dataset/dataset-1.json",
            appProperties: {
              learniumApp: "learnium",
              learniumKind: "dataset",
              datasetId: "dataset-1",
            },
          });
        }
        return jsonResponse(200, {
          files: [
            {
              id: "other",
              name: "notes.txt",
              appProperties: {},
            },
            {
              id: "dataset-file",
              name: "dataset/dataset-1.json",
              appProperties: {
                learniumApp: "learnium",
                learniumKind: "dataset",
                datasetId: "dataset-1",
              },
            },
          ],
        });
      },
    });

    const files = await listAppDataFiles();
    const metadata = await getFileMetadata("dataset-file");
    const inspection = await inspectLearniumAppData();

    assert.equal(files.length, 2);
    assert.equal(metadata.appProperties.datasetId, "dataset-1");
    assert.equal(inspection.dataset.detected, true);
    assert.equal(inspection.dataset.datasets[0].datasetId, "dataset-1");
    assert.equal(inspection.learniumFileCount, 1);
    assert.equal(
      requests.every((request) => request.method === "GET"),
      true,
    );
    assert.equal(
      requests.every((request) => String(request.url).includes("googleapis.com/drive/v3/files")),
      true,
    );
    assert.equal(
      requests.some((request) => String(request.url).includes("spaces=appDataFolder")),
      true,
    );
  });

  it("maps auth, network, and API failures without writing Drive", async () => {
    setDriveAdapterRuntimeForTests({
      getAccessToken: () => "memory-token",
      fetch: async () => jsonResponse(401, { error: "invalid" }),
    });
    await assert.rejects(listAppDataFiles(), (error) => error.code === DRIVE_ERROR_CODES.AUTH);

    setDriveAdapterRuntimeForTests({
      getAccessToken: () => "memory-token",
      fetch: async () => {
        throw new Error("offline");
      },
    });
    await assert.rejects(listAppDataFiles(), (error) => error.code === DRIVE_ERROR_CODES.NETWORK);

    setDriveAdapterRuntimeForTests({
      getAccessToken: () => "memory-token",
      fetch: async () => jsonResponse(403, { error: "quota" }),
    });
    await assert.rejects(listAppDataFiles(), (error) => error.code === DRIVE_ERROR_CODES.QUOTA);

    assert.throws(() => rejectDriveWrite("create a dataset"), (error) => {
      return error.code === DRIVE_ERROR_CODES.WRITE_FORBIDDEN;
    });
    assert.deepEqual(recogniseDatasetIdentity([]), {
      detected: false,
      count: 0,
      datasets: [],
    });
  });

  it("connects through the read-only adapter and never issues a write", async () => {
    const gis = createFakeGis();
    const methods = [];
    setGoogleAuthRuntimeForTests({
      isConfigured: () => true,
      getClientId: () => "public-client.apps.googleusercontent.com",
      loadGis: async () => gis,
      getGis: () => gis,
    });
    setDriveAdapterRuntimeForTests({
      fetch: async (_url, options) => {
        methods.push(options.method);
        return jsonResponse(200, { files: [] });
      },
    });

    const connected = await connectDrive();
    assert.equal(connected.connected, true);
    assert.equal(connected.dataset.detected, false);
    assert.equal(methods.includes("GET"), true);

    const reconnected = await reconnectDrive();
    assert.equal(reconnected.connected, true);

    const disconnected = await disconnectDrive();
    assert.equal(disconnected.connected, false);
    assert.equal(getDriveConnectionState().dataset.detected, false);
  });
});
