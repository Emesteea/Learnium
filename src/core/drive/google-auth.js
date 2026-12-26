import {
  DRIVE_APPDATA_SCOPE,
  GIS_SCRIPT_URL,
  isDriveConfigured,
  readGoogleClientId,
} from "./drive-config.js";
import { DRIVE_ERROR_CODES, createDriveError } from "./drive-errors.js";

const EXPIRY_SKEW_MS = 30_000;
const REAUTH_TIMEOUT_MS = 8_000;

const INTERACTION_ERRORS = new Set([
  "popup_failed_to_open",
  "popup_closed",
  "interaction_required",
  "consent_required",
  "login_required",
  "immediate_failed",
]);

const REVOKED_ERRORS = new Set(["access_denied", "invalid_grant"]);

const defaultRuntime = {
  getClientId: () => readGoogleClientId(),
  isConfigured: () => isDriveConfigured(),
  loadGis: loadGisFromGoogle,
  getGis: () => globalThis.google?.accounts?.oauth2 ?? null,
  now: () => Date.now(),
};

let runtime = { ...defaultRuntime };

let accessToken = null;
let expiresAt = 0;
let grantedScope = "";
let lastError = null;
let connecting = false;
let reauthorising = false;
let userDisconnected = false;
let lastFailure = null;
let tokenClient = null;
let tokenRequest = null;

function loadGisFromGoogle() {
  if (typeof document === "undefined") {
    return Promise.reject(
      createDriveError(
        DRIVE_ERROR_CODES.AUTH,
        "Google Identity Services can only load in the browser.",
      ),
    );
  }

  if (globalThis.google?.accounts?.oauth2) {
    return Promise.resolve(globalThis.google.accounts.oauth2);
  }

  const existing = document.querySelector(`script[src="${GIS_SCRIPT_URL}"]`);
  if (existing) {
    return waitForGis();
  }

  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      waitForGis().then(resolve, reject);
    };
    script.onerror = () => {
      reject(
        createDriveError(
          DRIVE_ERROR_CODES.NETWORK,
          "Learnium could not load Google Identity Services.",
        ),
      );
    };
    document.head.append(script);
  });
}

function waitForGis() {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      const gis = globalThis.google?.accounts?.oauth2;
      if (gis) {
        resolve(gis);
        return;
      }
      if (Date.now() - started > 8000) {
        reject(
          createDriveError(
            DRIVE_ERROR_CODES.AUTH,
            "Google Identity Services did not become ready.",
          ),
        );
        return;
      }
      setTimeout(tick, 50);
    };
    tick();
  });
}

function clearToken() {
  accessToken = null;
  expiresAt = 0;
  grantedScope = "";
}

function tokenIsFresh() {
  return Boolean(accessToken) && runtime.now() < expiresAt - EXPIRY_SKEW_MS;
}

function ensureTokenClient(gis) {
  if (tokenClient) return tokenClient;
  tokenClient = gis.initTokenClient({
    client_id: runtime.getClientId(),
    scope: DRIVE_APPDATA_SCOPE,
    callback: () => {},
    error_callback: () => {},
  });
  return tokenClient;
}

function gisErrorCode(error) {
  return String(
    error?.details?.error?.type ||
      error?.details?.error?.error ||
      error?.details?.error ||
      error?.type ||
      "",
  ).toLowerCase();
}

function classifyAuthFailure(error) {
  const code = gisErrorCode(error);
  const message = String(error?.message || "").toLowerCase();
  if (error?.code === DRIVE_ERROR_CODES.NETWORK) return "network";
  if (INTERACTION_ERRORS.has(code) || message.includes("popup") || message.includes("gesture")) {
    return "interaction";
  }
  if (REVOKED_ERRORS.has(code) || message.includes("scope") || message.includes("revok")) {
    return "revoked";
  }
  if (error?.expired) return "expired";
  return "auth";
}

function rememberFailure(error) {
  lastFailure = classifyAuthFailure(error);
  lastError =
    error instanceof Error
      ? error
      : createDriveError(DRIVE_ERROR_CODES.AUTH, "Google Drive authorisation failed.");
  if (lastFailure === "expired") {
    lastError.expired = true;
  }
}

export function setGoogleAuthRuntimeForTests(overrides = {}) {
  runtime = { ...defaultRuntime, ...overrides };
  tokenClient = null;
}

export function resetGoogleAuthForTests() {
  runtime = { ...defaultRuntime };
  clearToken();
  lastError = null;
  connecting = false;
  reauthorising = false;
  userDisconnected = false;
  lastFailure = null;
  tokenClient = null;
  tokenRequest = null;
}

export function getAccessToken() {
  if (!tokenIsFresh()) {
    if (accessToken) {
      clearToken();
      lastFailure = "expired";
      lastError = createDriveError(
        DRIVE_ERROR_CODES.AUTH,
        "Google Drive authorisation expired. Reconnect to continue.",
      );
      lastError.expired = true;
    }
    return null;
  }
  return accessToken;
}

export function getGoogleAuthStatus() {
  const configured = runtime.isConfigured();
  if (!configured) {
    return {
      configured: false,
      connected: false,
      expired: false,
      connecting: false,
      reauthorising: false,
      scope: DRIVE_APPDATA_SCOPE,
      expiresAt: null,
      error: lastError,
      status: "unconfigured",
    };
  }

  const fresh = tokenIsFresh();
  if (!fresh && accessToken) {
    getAccessToken();
  }

  let status = "disconnected";
  if (reauthorising) status = "reauthorising";
  else if (connecting) status = "connecting";
  else if (fresh) status = "connected";
  else if (userDisconnected) status = "disconnected-by-user";
  else if (lastFailure === "expired" || lastFailure === "interaction") status = "reconnect-required";
  else if (lastFailure) status = "authentication-failed";

  return {
    configured: true,
    connected: Boolean(fresh) && status === "connected",
    expired: lastFailure === "expired" && !fresh,
    connecting: connecting || reauthorising,
    reauthorising,
    scope: DRIVE_APPDATA_SCOPE,
    expiresAt: fresh ? expiresAt : null,
    error: lastError,
    status,
  };
}

export async function prepareGoogleAuth() {
  if (!runtime.isConfigured()) {
    throw createDriveError(
      DRIVE_ERROR_CODES.UNCONFIGURED,
      "Google Drive is not configured. Add the public client ID to enable Connect.",
    );
  }
  const gis = (await runtime.loadGis()) || runtime.getGis();
  if (!gis?.initTokenClient) {
    throw createDriveError(
      DRIVE_ERROR_CODES.AUTH,
      "Google Identity Services is unavailable.",
    );
  }
  ensureTokenClient(gis);
  return gis;
}

function rememberToken(response) {
  const token = response?.access_token;
  if (!token) {
    throw createDriveError(
      DRIVE_ERROR_CODES.AUTH,
      "Google did not return an access token.",
    );
  }

  const gis = runtime.getGis();
  if (
    gis?.hasGrantedAllScopes &&
    !gis.hasGrantedAllScopes(response, DRIVE_APPDATA_SCOPE)
  ) {
    throw createDriveError(
      DRIVE_ERROR_CODES.AUTH,
      "Google Drive authorisation did not grant the required app data scope.",
      { error: "access_denied" },
    );
  }

  const expiresInSec = Number(response.expires_in);
  accessToken = token;
  grantedScope = response.scope || DRIVE_APPDATA_SCOPE;
  expiresAt =
    runtime.now() +
    (Number.isFinite(expiresInSec) && expiresInSec > 0 ? expiresInSec : 3600) *
      1000;
  lastError = null;
  lastFailure = null;
  userDisconnected = false;
}

function requestTokenFromGis(gis, { prompt = "", timeoutMs = 0 } = {}) {
  if (tokenRequest) return tokenRequest;

  tokenRequest = new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            finish(
              createDriveError(
                DRIVE_ERROR_CODES.AUTH,
                "Google requires reconnection.",
                { error: "interaction_required" },
              ),
            );
          }, timeoutMs)
        : null;

    tokenClient = gis.initTokenClient({
      client_id: runtime.getClientId(),
      scope: DRIVE_APPDATA_SCOPE,
      callback: (response) => {
        try {
          if (response?.error) {
            finish(
              createDriveError(
                DRIVE_ERROR_CODES.AUTH,
                response.error_description ||
                  "Google Drive authorisation was not completed.",
                { error: response.error },
              ),
            );
            return;
          }
          rememberToken(response);
          finish();
        } catch (error) {
          finish(error);
        }
      },
      error_callback: (error) => {
        finish(
          createDriveError(
            DRIVE_ERROR_CODES.AUTH,
            error?.message || "Google Drive authorisation was cancelled.",
            { error },
          ),
        );
      },
    });
    tokenClient.requestAccessToken({ prompt });
  }).finally(() => {
    tokenRequest = null;
  });

  return tokenRequest;
}

async function acquireToken({ prompt, timeoutMs, mode }) {
  if (!runtime.isConfigured()) {
    lastError = createDriveError(
      DRIVE_ERROR_CODES.UNCONFIGURED,
      "Google Drive is not configured. Add the public client ID to enable Connect.",
    );
    throw lastError;
  }

  if (mode === "reauthorise") reauthorising = true;
  else connecting = true;
  lastError = null;

  try {
    const gis = runtime.getGis() || (await runtime.loadGis());
    if (!gis?.initTokenClient) {
      throw createDriveError(
        DRIVE_ERROR_CODES.AUTH,
        "Google Identity Services is unavailable.",
      );
    }
    await requestTokenFromGis(gis, { prompt, timeoutMs });
  } catch (error) {
    clearToken();
    rememberFailure(error);
    throw lastError;
  } finally {
    connecting = false;
    reauthorising = false;
  }

  return getGoogleAuthStatus();
}

export async function connectGoogleDrive() {
  return acquireToken({ prompt: "", timeoutMs: 0, mode: "connect" });
}

export async function reauthoriseGoogleDrive() {
  if (tokenIsFresh()) return getGoogleAuthStatus();
  return acquireToken({
    prompt: "none",
    timeoutMs: REAUTH_TIMEOUT_MS,
    mode: "reauthorise",
  });
}

export async function disconnectGoogleDrive() {
  const token = accessToken;
  const gis = runtime.getGis();
  clearToken();
  lastError = null;
  lastFailure = null;
  connecting = false;
  reauthorising = false;
  userDisconnected = true;

  if (token && gis?.revoke) {
    await new Promise((resolve) => {
      try {
        gis.revoke(token, () => resolve());
      } catch {
        resolve();
      }
    });
  }

  return getGoogleAuthStatus();
}

export function markGoogleAuthExpired() {
  clearToken();
  lastFailure = "expired";
  lastError = createDriveError(
    DRIVE_ERROR_CODES.AUTH,
    "Google Drive authorisation expired. Reconnect to continue.",
  );
  lastError.expired = true;
}

export function getGrantedScope() {
  return grantedScope;
}
