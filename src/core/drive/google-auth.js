import {
  DRIVE_APPDATA_SCOPE,
  GIS_SCRIPT_URL,
  isDriveConfigured,
  readGoogleClientId,
} from "./drive-config.js";
import { DRIVE_ERROR_CODES, createDriveError } from "./drive-errors.js";

const EXPIRY_SKEW_MS = 30_000;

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
let tokenClient = null;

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

export function setGoogleAuthRuntimeForTests(overrides = {}) {
  runtime = { ...defaultRuntime, ...overrides };
  tokenClient = null;
}

export function resetGoogleAuthForTests() {
  runtime = { ...defaultRuntime };
  clearToken();
  lastError = null;
  connecting = false;
  tokenClient = null;
}

export function getAccessToken() {
  if (!tokenIsFresh()) {
    if (accessToken) {
      clearToken();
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
      scope: DRIVE_APPDATA_SCOPE,
      expiresAt: null,
      error: lastError,
      status: "unconfigured",
    };
  }

  const fresh = tokenIsFresh();
  if (!fresh && accessToken) {
    clearToken();
  }

  let status = "disconnected";
  if (connecting) status = "connecting";
  else if (fresh) status = "connected";
  else if (lastError?.expired) status = "expired";
  else if (lastError) status = "error";

  return {
    configured: true,
    connected: fresh,
    expired: status === "expired",
    connecting,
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
}

function requestTokenFromGis(gis) {
  return new Promise((resolve, reject) => {
    tokenClient = gis.initTokenClient({
      client_id: runtime.getClientId(),
      scope: DRIVE_APPDATA_SCOPE,
      callback: (response) => {
        try {
          if (response?.error) {
            reject(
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
          resolve();
        } catch (error) {
          reject(error);
        }
      },
      error_callback: (error) => {
        reject(
          createDriveError(
            DRIVE_ERROR_CODES.AUTH,
            error?.message || "Google Drive authorisation was cancelled.",
            { error },
          ),
        );
      },
    });
    tokenClient.requestAccessToken({ prompt: "" });
  });
}

export async function connectGoogleDrive() {
  if (!runtime.isConfigured()) {
    lastError = createDriveError(
      DRIVE_ERROR_CODES.UNCONFIGURED,
      "Google Drive is not configured. Add the public client ID to enable Connect.",
    );
    throw lastError;
  }

  connecting = true;
  lastError = null;

  try {
    const gis = runtime.getGis() || (await runtime.loadGis());
    if (!gis?.initTokenClient) {
      throw createDriveError(
        DRIVE_ERROR_CODES.AUTH,
        "Google Identity Services is unavailable.",
      );
    }
    await requestTokenFromGis(gis);
  } catch (error) {
    clearToken();
    lastError =
      error instanceof Error
        ? error
        : createDriveError(
            DRIVE_ERROR_CODES.AUTH,
            "Google Drive authorisation failed.",
          );
    throw lastError;
  } finally {
    connecting = false;
  }

  return getGoogleAuthStatus();
}

export async function disconnectGoogleDrive() {
  const token = accessToken;
  const gis = runtime.getGis();
  clearToken();
  lastError = null;
  connecting = false;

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
  lastError = createDriveError(
    DRIVE_ERROR_CODES.AUTH,
    "Google Drive authorisation expired. Reconnect to continue.",
  );
  lastError.expired = true;
}

export function getGrantedScope() {
  return grantedScope;
}
