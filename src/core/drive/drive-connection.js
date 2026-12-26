import { inspectLearniumAppData } from "./drive-adapter.js";
import { DRIVE_ERROR_CODES, createDriveError, isDriveError } from "./drive-errors.js";
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  getAccessToken,
  getGoogleAuthStatus,
  prepareGoogleAuth,
  reauthoriseGoogleDrive,
} from "./google-auth.js";
import { runSyncPass } from "../sync/sync-engine.js";
import { readSyncCursors, writeSyncCursors } from "../sync/sync-cursors.js";

let lastInspection = null;
let lastDriveError = null;

function serialiseError(error) {
  if (!error) return null;
  return {
    code: error.code || DRIVE_ERROR_CODES.API,
    message: error.message || "Google Drive request failed.",
  };
}

export function getDriveConnectionState() {
  const auth = getGoogleAuthStatus();
  return {
    ...auth,
    dataset: lastInspection?.dataset ?? {
      detected: false,
      count: 0,
      datasets: [],
    },
    inspection: lastInspection,
    driveError: lastDriveError,
  };
}

async function refreshInspection() {
  lastInspection = await inspectLearniumAppData();
  lastDriveError = null;
  return lastInspection;
}

export async function prepareDriveConnection() {
  if (!getGoogleAuthStatus().configured) {
    return getDriveConnectionState();
  }
  try {
    await prepareGoogleAuth();
  } catch (error) {
    lastDriveError = serialiseError(error);
  }
  return getDriveConnectionState();
}

async function readDriveSessionWanted() {
  try {
    const cursors = await readSyncCursors();
    return Boolean(cursors.driveSessionWanted);
  } catch {
    return false;
  }
}

async function writeDriveSessionWanted(wanted) {
  try {
    await writeSyncCursors({ driveSessionWanted: Boolean(wanted) });
  } catch {
    // Local use continues if the non-secret session hint cannot be stored.
  }
}

export async function restoreDriveConnection() {
  if (!getGoogleAuthStatus().configured) {
    return getDriveConnectionState();
  }

  try {
    await prepareGoogleAuth();
  } catch (error) {
    lastDriveError = serialiseError(error);
    return getDriveConnectionState();
  }

  if (!(await readDriveSessionWanted())) {
    return getDriveConnectionState();
  }

  try {
    await reauthoriseGoogleDrive();
    if (!getAccessToken()) {
      lastDriveError = serialiseError(
        createDriveError(
          DRIVE_ERROR_CODES.AUTH,
          "Google requires reconnection.",
        ),
      );
      return getDriveConnectionState();
    }
    await refreshInspection();
    try {
      await runSyncPass();
      await refreshInspection();
    } catch (syncError) {
      lastDriveError = serialiseError(syncError);
    }
  } catch (error) {
    lastInspection = null;
    lastDriveError = serialiseError(
      error?.message
        ? error
        : createDriveError(DRIVE_ERROR_CODES.AUTH, "Google requires reconnection."),
    );
  }
  return getDriveConnectionState();
}

export async function connectDrive() {
  lastDriveError = null;
  try {
    await connectGoogleDrive();
    await writeDriveSessionWanted(true);
    await refreshInspection();
    try {
      const cursors = await readSyncCursors().catch(() => ({ joinedDataset: false }));
      await runSyncPass({ firstConnection: !cursors.joinedDataset });
      await refreshInspection();
    } catch (syncError) {
      lastDriveError = serialiseError(syncError);
    }
  } catch (error) {
    lastInspection = null;
    lastDriveError = serialiseError(error);
    throw error;
  }
  return getDriveConnectionState();
}

export async function reconnectDrive() {
  return connectDrive();
}

export async function disconnectDrive() {
  lastInspection = null;
  lastDriveError = null;
  await disconnectGoogleDrive();
  await writeDriveSessionWanted(false);
  return getDriveConnectionState();
  // Disconnect leaves local data, the outbox, and remote files unchanged.
}

export async function refreshDriveInspection() {
  const auth = getGoogleAuthStatus();
  if (!auth.connected) {
    throw createDriveError(
      DRIVE_ERROR_CODES.AUTH,
      "Google Drive is not connected.",
    );
  }
  try {
    await refreshInspection();
  } catch (error) {
    lastDriveError = serialiseError(error);
    throw error;
  }
  return getDriveConnectionState();
}

export function resetDriveConnectionForTests() {
  lastInspection = null;
  lastDriveError = null;
}

export function driveConnectionErrorMessage(error) {
  if (isDriveError(error) || error?.message) {
    return error.message;
  }
  return "Google Drive request failed.";
}
