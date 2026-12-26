import { getAccessToken, getGoogleAuthStatus } from "../drive/google-auth.js";
import { inspectLearniumAppData } from "../drive/drive-adapter.js";
import { isStorageStale } from "../database/learnium-db.js";
import { classifyFirstConnection } from "./first-connection.js";
import {
  identityFileIsComplete,
  localDatabaseHasData,
  publishCompleteDataset,
  resumeInterruptedPublish,
} from "./dataset-publish.js";
import { downloadAndApplyRemoteChanges, uploadPendingLocalChanges } from "./incremental-sync.js";
import { restoreRemoteDataset } from "./restore-remote.js";
import { readSyncCursors, writeSyncCursors } from "./sync-cursors.js";
import { subscribeLocalChange } from "./sync-events.js";
import { withSyncLease } from "./sync-lease.js";
import { listOpenConflicts, resumeInterruptedResolutions } from "./conflicts.js";
import { maybeWriteRecoverySnapshot, resumeInterruptedSnapshotUpload } from "./recovery-snapshots.js";
import { listOutbox, pendingOutboxCount, putOutboxRow } from "./outbox.js";
import { readLocalLearningState } from "./local-state.js";

const DEBOUNCE_MS = 2000;
const POLL_MS = 5 * 60 * 1000;

let started = false;
let debounceTimer = null;
let pollTimer = null;
let passInFlight = false;
let lastState = {
  syncStatus: "idle",
  pendingCount: 0,
  openConflictCount: 0,
};

export function getSyncEngineState() {
  return { ...lastState };
}

async function refreshVisibleState() {
  try {
    const cursors = await readSyncCursors();
    const local = await readLocalLearningState();
    lastState = {
      syncStatus: cursors.syncStatus || "idle",
      pendingCount: await pendingOutboxCount(),
      openConflictCount: (await listOpenConflicts()).length,
      datasetId: cursors.datasetId,
      joinedDataset: cursors.joinedDataset,
      keepSeparate: cursors.keepSeparate,
      lastSyncAt: cursors.lastSyncAt,
      lastSyncError: cursors.lastSyncError,
      pendingDatasetIds: cursors.pendingDatasetIds || [],
      localChallengeCount: (local.challenges || []).length,
    };
  } catch {
    // Settings can still render Drive connection state.
  }
  return getSyncEngineState();
}

async function runFirstConnection() {
  const inspection = await inspectLearniumAppData();
  const localHasData = await localDatabaseHasData();
  const classified = classifyFirstConnection({
    localHasData,
    files: inspection.files || [],
  });

  if (classified.action === "choose-dataset") {
    await writeSyncCursors({
      syncStatus: "choose-dataset",
      pendingDatasetIds: classified.identityFiles.map(
        (file) => file.appProperties?.datasetId,
      ),
    });
    return classified;
  }

  if (classified.action === "incomplete-remote") {
    await writeSyncCursors({ syncStatus: "degraded" });
    return classified;
  }

  if (classified.action === "join-required") {
    const identity = classified.identityFiles[0];
    if (!(await identityFileIsComplete(identity))) {
      await writeSyncCursors({ syncStatus: "degraded" });
      return { action: "incomplete-remote" };
    }
    await writeSyncCursors({
      syncStatus: "join-required",
      datasetId: identity.appProperties.datasetId,
    });
    return classified;
  }

  if (classified.action === "restore-remote") {
    const identity = classified.identityFiles[0];
    if (!(await identityFileIsComplete(identity))) {
      await writeSyncCursors({ syncStatus: "degraded" });
      return { action: "incomplete-remote" };
    }
    await restoreRemoteDataset(identity.appProperties.datasetId);
    return { action: "restored" };
  }

  if (classified.action === "publish-empty" || classified.action === "publish-local") {
    await publishCompleteDataset();
    return { action: "published" };
  }

  return classified;
}

export async function runSyncPass({ firstConnection = false } = {}) {
  if (passInFlight || isStorageStale()) {
    return { ran: false };
  }
  if (getGoogleAuthStatus().reauthorising) {
    return { ran: false, reason: "reauthorising" };
  }
  if (!getAccessToken()) {
    try {
      await writeSyncCursors({ syncStatus: "needs-reauth" });
      await refreshVisibleState();
    } catch {
      // Local use continues when storage or Drive auth is unavailable.
    }
    return { ran: false, reason: "needs-reauth" };
  }

  passInFlight = true;
  try {
    const leased = await withSyncLease(async () => {
      const resumed = await resumeInterruptedPublish();
      await resumeInterruptedSnapshotUpload();
      await resumeInterruptedResolutions();
      const cursors = await readSyncCursors();
      if (firstConnection && !cursors.joinedDataset && !cursors.keepSeparate) {
        await runFirstConnection();
      }
      const next = await readSyncCursors();
      if (next.joinedDataset && !next.keepSeparate && next.syncStatus !== "join-required") {
        const remote = await downloadAndApplyRemoteChanges();
        if (remote?.degraded) {
          return remote;
        }
        await uploadPendingLocalChanges();
        await maybeWriteRecoverySnapshot({
          applied: remote?.applied || 0,
          appliedDeletes: Boolean(remote?.appliedDeletes),
          force: remote?.recovered === true,
        });
        await writeSyncCursors({
          syncStatus: "idle",
          lastSyncAt: new Date().toISOString(),
          lastSyncError: null,
        });
      }
      return resumed;
    });
    await refreshVisibleState();
    return leased;
  } catch (error) {
    const auth = error?.code === "DRIVE_AUTH";
    try {
      await writeSyncCursors({
        syncStatus: auth ? "needs-reauth" : "error",
        lastSyncError: error.message,
      });
      await refreshVisibleState();
    } catch {
      // Keep the outbox and local data even if cursor writes fail.
    }
    return { ran: false, error };
  } finally {
    passInFlight = false;
  }
}

function scheduleDebouncedPass() {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    runSyncPass();
  }, DEBOUNCE_MS);
}

function schedulePoll() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(() => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      return;
    }
    runSyncPass();
  }, POLL_MS);
}

async function persistPendingUploadMarker() {
  try {
    const cursors = await readSyncCursors();
    if (!cursors.joinedDataset || cursors.keepSeparate) return;
    if ((cursors.journalSeq || 0) <= (cursors.uploadedJournalSeq || 0)) return;
    const existing = (await listOutbox()).find(
      (row) => row.opId === "pending-local-upload" && row.status !== "done",
    );
    if (existing) return;
    await putOutboxRow({
      opId: "pending-local-upload",
      kind: "upload-journal",
      status: "pending",
      deviceId: cursors.deviceId,
      datasetId: cursors.datasetId,
      fromSeq: (cursors.uploadedJournalSeq || 0) + 1,
      toSeq: cursors.journalSeq,
    });
  } catch {
    // Local saves must not fail because the outbox marker could not be written.
  }
}

export function startSyncRuntime() {
  if (started || typeof window === "undefined") return;
  started = true;
  subscribeLocalChange(() => {
    persistPendingUploadMarker();
    scheduleDebouncedPass();
  });
  window.addEventListener("online", () => runSyncPass());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") runSyncPass();
  });
  schedulePoll();
  refreshVisibleState();
  runSyncPass();
  setInterval(() => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      return;
    }
    runSyncPass();
  }, 10_000);
}

export async function keepDatasetsSeparate() {
  await writeSyncCursors({
    keepSeparate: true,
    syncStatus: "keep-separate",
    joinedDataset: false,
  });
  await refreshVisibleState();
}

export async function joinWithoutReplacing() {
  const cursors = await readSyncCursors();
  if (!cursors.datasetId) {
    throw new Error("No remote dataset is available to join.");
  }
  await restoreRemoteDataset(cursors.datasetId, { joinWithoutReplacing: true });
  await runSyncPass();
}

export async function chooseDataset(datasetId) {
  await writeSyncCursors({ datasetId });
  if (await localDatabaseHasData()) {
    await writeSyncCursors({ syncStatus: "join-required" });
    await refreshVisibleState();
    return;
  }
  await restoreRemoteDataset(datasetId);
  await refreshVisibleState();
}

export async function refreshSyncEngineState() {
  return refreshVisibleState();
}
