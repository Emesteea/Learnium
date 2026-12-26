import {
  createAppDataFile,
  downloadFileText,
  generateAppDataIds,
  getStartPageToken,
  listAppDataFiles,
  listDriveChanges,
  updateOwnDeviceFile,
} from "../drive/drive-adapter.js";
import { isPermanentDriveError, isRetryableDriveError } from "../drive/drive-errors.js";
import { applyJournalPack, applyTombstonePack } from "./apply-remote.js";
import {
  listOutbox,
  nextRetryAt,
  putOutboxRow,
  retryExhausted,
  updateOutboxRow,
} from "./outbox.js";
import { readJournalAfter, readLocalLearningState } from "./local-state.js";
import { recoverFromValidatedHistory } from "./recovery.js";
import { buildDeviceFile, buildJournalPack, buildTombstonePack } from "./snapshot.js";
import { checkPackContinuity } from "./snapshot-order.js";
import { readSyncCursors, writeSyncCursors } from "./sync-cursors.js";
import { DRIVE_FORMATS, parseAndValidateRemoteFile } from "./validate-remote.js";

async function uploadOutboxFile(row) {
  await updateOutboxRow(row.opId, { status: "in-flight" });
  const result = await createAppDataFile({
    fileId: row.driveFileId,
    name: row.fileName,
    content: row.content,
    kind: row.kindName,
    datasetId: row.datasetId,
    deviceId: row.deviceId,
    contentSha256: row.contentSha256,
    writerDeviceId: row.deviceId,
    resumableUri: row.resumableUri,
    onSession: (resumableUri) =>
      updateOutboxRow(row.opId, { status: "in-flight", resumableUri }),
  });
  if (result.incomplete) {
    await updateOutboxRow(row.opId, {
      status: "pending",
      resumableUri: result.resumableUri,
    });
    return false;
  }
  if (result.restart) {
    await updateOutboxRow(row.opId, { status: "pending", resumableUri: null });
    return false;
  }
  if (result.conflict) {
    const existingHash = result.metadata?.appProperties?.contentSha256;
    if (existingHash && existingHash !== row.contentSha256) {
      throw new Error("A Drive pack with this id exists with a different hash.");
    }
  }
  const text = await downloadFileText(row.driveFileId);
  const validated = await parseAndValidateRemoteFile({
    bytes: text,
    expectedSha256: row.contentSha256,
    expectedFormat: row.expectedFormat,
    datasetId: row.datasetId,
  });
  if (!validated.ok) {
    throw new Error(validated.error);
  }
  await updateOutboxRow(row.opId, { status: "done", resumableUri: null, lastError: null });
  return true;
}

export async function uploadPendingLocalChanges() {
  const cursors = await readSyncCursors();
  if (!cursors.joinedDataset || cursors.keepSeparate) return { uploaded: false };

  const pending = (await listOutbox()).filter(
    (row) =>
      (row.kind === "upload-journal" || row.kind === "upload-tombstones") &&
      row.status !== "done" &&
      row.content &&
      row.driveFileId,
  );

  let rows = pending;
  if (rows.length === 0) {
    const entries = await readJournalAfter(cursors.uploadedJournalSeq);
    if (entries.length === 0) return { uploaded: false };
    const pack = await buildJournalPack(cursors.datasetId, cursors.deviceId, entries);
    const ids = await generateAppDataIds(2);
    const journalRow = await putOutboxRow({
      opId: `journal-${cursors.deviceId}-${pack.fromSeq}-${pack.toSeq}`,
      kind: "upload-journal",
      kindName: "journal",
      expectedFormat: DRIVE_FORMATS.journal,
      status: "pending",
      deviceId: cursors.deviceId,
      datasetId: cursors.datasetId,
      fromSeq: pack.fromSeq,
      toSeq: pack.toSeq,
      fileName: `journal/${cursors.deviceId}-${pack.fromSeq}-${pack.toSeq}.json`,
      driveFileId: ids[0],
      contentSha256: pack.contentSha256,
      content: pack.text,
    });
    rows = [journalRow];

    const deleted = entries.some((entry) => entry.operation === "delete");
    if (deleted) {
      const state = await readLocalLearningState();
      const tombstones = await buildTombstonePack(
        cursors.datasetId,
        cursors.deviceId,
        state.tombstones || [],
      );
      const tombstoneRow = await putOutboxRow({
        opId: `tombstones-${cursors.deviceId}-${pack.toSeq}`,
        kind: "upload-tombstones",
        kindName: "tombstones",
        expectedFormat: DRIVE_FORMATS.tombstones,
        status: "pending",
        deviceId: cursors.deviceId,
        datasetId: cursors.datasetId,
        fileName: `tombstones/${cursors.deviceId}-${pack.toSeq}.json`,
        driveFileId: ids[1],
        contentSha256: tombstones.contentSha256,
        content: tombstones.text,
      });
      rows.push(tombstoneRow);
    }
  }

  for (const row of rows) {
    if (retryExhausted(row.attemptCount) && row.status === "failed") {
      continue;
    }
    if (row.nextAttemptAt && Date.parse(row.nextAttemptAt) > Date.now()) {
      continue;
    }
    try {
      await uploadOutboxFile(row);
    } catch (error) {
      const attemptCount = (row.attemptCount || 0) + 1;
      const permanent = isPermanentDriveError(error) || retryExhausted(attemptCount);
      await updateOutboxRow(row.opId, {
        status: "failed",
        attemptCount: permanent && !isRetryableDriveError(error) ? Math.max(attemptCount, 5) : attemptCount,
        nextAttemptAt: permanent ? null : nextRetryAt(attemptCount),
        lastError: error.message,
      });
      throw error;
    }
  }

  const remaining = (await listOutbox()).filter(
    (row) =>
      (row.kind === "upload-journal" || row.kind === "upload-tombstones") &&
      row.status !== "done" &&
      row.content &&
      row.driveFileId,
  );
  if (remaining.length > 0) return { uploaded: false };

  const marker = (await listOutbox()).find((row) => row.opId === "pending-local-upload");
  if (marker && marker.status !== "done") {
    await updateOutboxRow(marker.opId, { status: "done" });
  }

  const journalRows = (await listOutbox()).filter(
    (row) => row.kind === "upload-journal" && row.status === "done",
  );
  const latest = journalRows.reduce(
    (max, row) => Math.max(max, row.toSeq || 0),
    cursors.uploadedJournalSeq || 0,
  );

  const files = await listAppDataFiles();
  const deviceFile = files.find(
    (file) =>
      file.appProperties?.learniumKind === "device" &&
      file.appProperties?.deviceId === cursors.deviceId,
  );
  const device = await buildDeviceFile(cursors.datasetId, cursors.deviceId, latest);
  if (deviceFile) {
    await updateOwnDeviceFile({
      fileId: deviceFile.id,
      content: device.text,
      deviceId: cursors.deviceId,
      datasetId: cursors.datasetId,
      contentSha256: device.contentSha256,
    });
  }

  await writeSyncCursors({ uploadedJournalSeq: latest });
  return { uploaded: true, uploadedJournalSeq: latest };
}

export async function downloadAndApplyRemoteChanges() {
  const cursors = await readSyncCursors();
  if (!cursors.joinedDataset || cursors.keepSeparate) return { applied: 0 };
  if (cursors.syncStatus === "join-required" || cursors.syncStatus === "choose-dataset") {
    return { applied: 0 };
  }

  let pageToken = cursors.startPageToken;
  let nextPageToken = pageToken;
  if (!pageToken) {
    nextPageToken = await getStartPageToken();
  } else {
    const listed = await listDriveChanges(pageToken);
    nextPageToken = listed.newStartPageToken || pageToken;
  }

  const files = await listAppDataFiles();
  const appliedHashes = { ...(cursors.appliedPackHashes || {}) };
  const remoteHeads = { ...(cursors.remoteJournalHeads || {}) };
  const packs = files
    .filter(
      (file) =>
        file.appProperties?.learniumKind === "journal" &&
        file.appProperties?.datasetId === cursors.datasetId &&
        file.appProperties?.deviceId !== cursors.deviceId,
    )
    .sort((left, right) => String(left.name).localeCompare(String(right.name)));
  const tombstonePacks = files.filter(
    (file) =>
      file.appProperties?.learniumKind === "tombstones" &&
      file.appProperties?.datasetId === cursors.datasetId &&
      file.appProperties?.deviceId !== cursors.deviceId,
  );

  let applied = 0;
  let appliedDeletes = false;
  const validatedPacks = [];
  for (const file of packs) {
    const knownHash = appliedHashes[file.id];
    if (knownHash && knownHash === file.appProperties?.contentSha256) {
      continue;
    }
    const text = await downloadFileText(file.id);
    const validated = await parseAndValidateRemoteFile({
      bytes: text,
      expectedSha256: file.appProperties?.contentSha256,
      expectedFormat: DRIVE_FORMATS.journal,
      datasetId: cursors.datasetId,
    });
    if (!validated.ok) {
      const recovered = await recoverFromValidatedHistory(cursors.datasetId);
      if (!recovered.recovered) {
        await writeSyncCursors({
          syncStatus: "degraded",
          lastSyncError: `${file.name}: ${validated.error}`,
        });
        return { applied, degraded: true };
      }
      return { applied, recovered: true };
    }
    validatedPacks.push({ file, payload: validated.payload });
  }

  const continuity = checkPackContinuity(remoteHeads, validatedPacks);
  if (continuity && validatedPacks.length > 0 && Object.keys(remoteHeads).length > 0) {
    const recovered = await recoverFromValidatedHistory(cursors.datasetId);
    if (!recovered.recovered) {
      await writeSyncCursors({
        syncStatus: "degraded",
        lastSyncError: continuity,
      });
      return { applied, degraded: true };
    }
    return { applied, recovered: true };
  }

  for (const pack of validatedPacks) {
    const results = await applyJournalPack(pack.payload, { fileId: pack.file.id });
    applied += results.filter((row) => row.status !== "duplicate").length;
    appliedDeletes = appliedDeletes || results.some((row) => row.status === "deleted");
    appliedHashes[pack.file.id] = pack.file.appProperties?.contentSha256;
    remoteHeads[pack.payload.deviceId] = Math.max(
      Number(remoteHeads[pack.payload.deviceId] || 0),
      Number(pack.payload.toSeq || 0),
    );
  }

  for (const file of tombstonePacks) {
    const knownHash = appliedHashes[file.id];
    if (knownHash && knownHash === file.appProperties?.contentSha256) {
      continue;
    }
    const text = await downloadFileText(file.id);
    const validated = await parseAndValidateRemoteFile({
      bytes: text,
      expectedSha256: file.appProperties?.contentSha256,
      expectedFormat: DRIVE_FORMATS.tombstones,
      datasetId: cursors.datasetId,
    });
    if (!validated.ok) {
      const recovered = await recoverFromValidatedHistory(cursors.datasetId);
      if (!recovered.recovered) {
        await writeSyncCursors({
          syncStatus: "degraded",
          lastSyncError: `${file.name}: ${validated.error}`,
        });
        return { applied, degraded: true };
      }
      return { applied, recovered: true };
    }
    const results = await applyTombstonePack(validated.payload, { fileId: file.id });
    applied += results.length;
    appliedDeletes = appliedDeletes || results.some((row) => row.status === "deleted");
    appliedHashes[file.id] = file.appProperties?.contentSha256;
  }

  await writeSyncCursors({
    startPageToken: nextPageToken,
    lastSyncAt: new Date().toISOString(),
    appliedPackHashes: appliedHashes,
    remoteJournalHeads: remoteHeads,
  });
  return { applied, appliedDeletes };
}
