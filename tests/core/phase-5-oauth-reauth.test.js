import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { DRIVE_APPDATA_SCOPE } from "../../src/core/drive/drive-config.js";
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  getAccessToken,
  getGoogleAuthStatus,
  markGoogleAuthExpired,
  reauthoriseGoogleDrive,
  resetGoogleAuthForTests,
  setGoogleAuthRuntimeForTests,
} from "../../src/core/drive/google-auth.js";

function createFakeGis({
  token = "memory-token",
  expiresIn = 3600,
  grantScope = true,
  promptError = null,
  delayMs = 0,
} = {}) {
  const calls = [];
  return {
    calls,
    initTokenClient(config) {
      calls.push({ type: "init", scope: config.scope });
      return {
        requestAccessToken(override = {}) {
          calls.push({ type: "request", prompt: override.prompt ?? "" });
          const respond = () => {
            if (promptError) {
              if (promptError.callback) {
                config.callback({
                  error: promptError.callback,
                  error_description: promptError.message || promptError.callback,
                });
                return;
              }
              config.error_callback({
                type: promptError.type || "popup_failed_to_open",
                message: promptError.message || "Google requires reconnection.",
              });
              return;
            }
            config.callback({
              access_token: token,
              expires_in: expiresIn,
              scope: DRIVE_APPDATA_SCOPE,
            });
          };
          if (delayMs > 0) setTimeout(respond, delayMs);
          else respond();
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

function useGis(gis, extra = {}) {
  setGoogleAuthRuntimeForTests({
    isConfigured: () => true,
    getClientId: () => "public-client.apps.googleusercontent.com",
    loadGis: async () => gis,
    getGis: () => gis,
    ...extra,
  });
}

afterEach(() => {
  resetGoogleAuthForTests();
});

describe("Phase 5 GIS reauthorisation", () => {
  it("keeps a reauthorised token in memory and reports Connected", async () => {
    const gis = createFakeGis();
    useGis(gis);
    await reauthoriseGoogleDrive();
    assert.equal(getAccessToken(), "memory-token");
    assert.equal(getGoogleAuthStatus().status, "connected");
    assert.equal(getGoogleAuthStatus().connected, true);
    assert.equal(gis.calls.some((call) => call.prompt === "none"), true);
  });

  it("shows Reconnect required when Google needs interaction", async () => {
    const gis = createFakeGis({
      promptError: { type: "popup_failed_to_open", message: "popup blocked" },
    });
    useGis(gis);
    await assert.rejects(reauthoriseGoogleDrive());
    const status = getGoogleAuthStatus();
    assert.equal(status.connected, false);
    assert.equal(status.status, "reconnect-required");
    assert.equal(getAccessToken(), null);
  });

  it("shows Authentication failed when consent was revoked", async () => {
    const gis = createFakeGis({ grantScope: false });
    useGis(gis);
    await assert.rejects(reauthoriseGoogleDrive());
    assert.equal(getGoogleAuthStatus().status, "authentication-failed");
    assert.equal(getGoogleAuthStatus().connected, false);
  });

  it("shows Authentication failed after a GIS network failure", async () => {
    setGoogleAuthRuntimeForTests({
      isConfigured: () => true,
      getClientId: () => "public-client.apps.googleusercontent.com",
      loadGis: async () => {
        const error = new Error("Learnium could not load Google Identity Services.");
        error.code = "DRIVE_NETWORK";
        throw error;
      },
      getGis: () => null,
    });
    await assert.rejects(reauthoriseGoogleDrive());
    assert.equal(getGoogleAuthStatus().status, "authentication-failed");
    assert.equal(getGoogleAuthStatus().connected, false);
  });

  it("reports Disconnected by user after explicit disconnect and does not stay Connected", async () => {
    const gis = createFakeGis();
    useGis(gis);
    await connectGoogleDrive();
    await disconnectGoogleDrive();
    const status = getGoogleAuthStatus();
    assert.equal(status.connected, false);
    assert.equal(status.status, "disconnected-by-user");
    assert.equal(getAccessToken(), null);
  });

  it("reports Reconnect required after expiry and never Connected without a token", async () => {
    let now = 1_000;
    const gis = createFakeGis({ expiresIn: 3600 });
    useGis(gis, { now: () => now });
    await connectGoogleDrive();
    now = 1_000 + 3600 * 1000;
    assert.equal(getAccessToken(), null);
    const status = getGoogleAuthStatus();
    assert.equal(status.connected, false);
    assert.equal(status.status, "reconnect-required");
    markGoogleAuthExpired();
    assert.equal(getGoogleAuthStatus().connected, false);
  });

  it("does not start a second token request while one is in flight", async () => {
    const gis = createFakeGis({ delayMs: 40 });
    useGis(gis);
    const first = reauthoriseGoogleDrive();
    const second = reauthoriseGoogleDrive();
    await Promise.all([first, second]);
    assert.equal(gis.calls.filter((call) => call.type === "request").length, 1);
    assert.equal(getGoogleAuthStatus().connected, true);
  });

  it("starts Drive restore before the sync runtime", async () => {
    const { readFile } = await import("node:fs/promises");
    const source = await readFile(new URL("../../src/app/start-app.js", import.meta.url), "utf8");
    assert.equal(
      source.indexOf("await restoreDriveConnection") < source.indexOf("startSyncRuntime();"),
      true,
    );
    assert.match(source, /await restoreDriveConnection/);
  });
});
