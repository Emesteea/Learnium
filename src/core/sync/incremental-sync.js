import {
  createAppDataFile,
  downloadFileText,
  generateAppDataIds,
  getStartPageToken,
  listAppDataFiles,
  listDriveChanges,
  updateOwnDeviceFile,
} from "../drive/drive-adapter.js";
import { applyJournalPack, applyTombstonePack } from "./apply-remote.js";
import { listOutbox, nextRetryAt, putOutboxRow, updateOutboxRow } from "./outbox.js";
import { readJournalAfter, readLocalLearningState } from "./local-state.js";
import { buildDeviceFile, buildJournalPack, buildTombstonePack } from "./snapshot.js";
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
    if (row.nextAttemptAt && Date.parse(row.nextAttemptAt) > Date.now()) {
      continue;
    }
    try {
      await uploadOutboxFile(row);
    } catch (error) {
      const attemptCount = (row.attemptCount || 0) + 1;
      await updateOutboxRow(row.opId, {
        status: "failed",
        attemptCount,
        nextAttemptAt: nextRetryAt(attemptCount),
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
  for (const file of packs) {
    const text = await downloadFileText(file.id);
    const validated = await parseAndValidateRemoteFile({
      bytes: text,
      expectedSha256: file.appProperties?.contentSha256,
      expectedFormat: DRIVE_FORMATS.journal,
      datasetId: cursors.datasetId,
    });
    if (!validated.ok) {
      await writeSyncCursors({
        syncStatus: "degraded",
        lastSyncError: `${file.name}: ${validated.error}`,
      });
      return { applied, degraded: true };
    }
    const results = await applyJournalPack(validated.payload, { fileId: file.id });
    applied += results.filter((row) => row.status !== "duplicate").length;
  }

  for (const file of tombstonePacks) {
    const text = await downloadFileText(file.id);
    const validated = await parseAndValidateRemoteFile({
      bytes: text,
      expectedSha256: file.appProperties?.contentSha256,
      expectedFormat: DRIVE_FORMATS.tombstones,
      datasetId: cursors.datasetId,
    });
    if (!validated.ok) {
      await writeSyncCursors({
        syncStatus: "degraded",
        lastSyncError: `${file.name}: ${validated.error}`,
      });
      return { applied, degraded: true };
    }
    const results = await applyTombstonePack(validated.payload, { fileId: file.id });
    applied += results.length;
  }

  await writeSyncCursors({
    startPageToken: nextPageToken,
    lastSyncAt: new Date().toISOString(),
  });
  return { applied };
}
