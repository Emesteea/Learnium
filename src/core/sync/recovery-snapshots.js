import {
  createAppDataFile,
  deleteSupersededSnapshot,
  downloadFileText,
  generateAppDataIds,
  listAppDataFiles,
} from "../drive/drive-adapter.js";
import { sha256Hex } from "./content-hash.js";
import { listOutbox, putOutboxRow, updateOutboxRow } from "./outbox.js";
import { buildDriveSnapshot } from "./snapshot.js";
import {
  orderSnapshotsByJournalHeads,
  selectLatestValidSnapshots,
  snapshotsSafeToDelete,
} from "./snapshot-order.js";
import { readSyncCursors, writeSyncCursors } from "./sync-cursors.js";
import { DRIVE_FORMATS, parseAndValidateRemoteFile } from "./validate-remote.js";

const SNAPSHOT_PACK_INTERVAL = 8;
const SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

async function validateSnapshotFile(file, datasetId) {
  const text = await downloadFileText(file.id);
  const hash = await sha256Hex(text);
  const declared = file.appProperties?.contentSha256 || "";
  if (!declared || declared !== hash) {
    return { valid: false, fileId: file.id, error: "Snapshot hash does not match." };
  }
  const validated = await parseAndValidateRemoteFile({
    bytes: text,
    expectedSha256: declared,
    expectedFormat: DRIVE_FORMATS.snapshot,
    datasetId,
  });
  if (!validated.ok) {
    return { valid: false, fileId: file.id, error: validated.error };
  }
  if (Number(validated.payload.schemaVersion) !== 4) {
    return { valid: false, fileId: file.id, error: "Snapshot schemaVersion is not 4." };
  }
  return {
    valid: true,
    fileId: file.id,
    name: file.name,
    contentSha256: declared,
    journalHeads: validated.payload.journalHeads || {},
    payload: validated.payload,
    text,
  };
}

export async function listValidatedSnapshots(datasetId, files = null) {
  const listed = files || (await listAppDataFiles());
  const snapshotFiles = listed.filter(
    (file) =>
      file.appProperties?.learniumKind === "snapshot" &&
      file.appProperties?.datasetId === datasetId,
  );
  const snapshots = [];
  for (const file of snapshotFiles) {
    try {
      snapshots.push(await validateSnapshotFile(file, datasetId));
    } catch (error) {
      snapshots.push({
        valid: false,
        fileId: file.id,
        error: error.message || "Snapshot could not be downloaded.",
      });
    }
  }
  return snapshots;
}

async function uploadSnapshotRow(row) {
  await updateOutboxRow(row.opId, { status: "in-flight" });
  const result = await createAppDataFile({
    fileId: row.driveFileId,
    name: row.fileName,
    content: row.content,
    kind: "snapshot",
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
    return { uploaded: false, interrupted: true };
  }
  if (result.restart) {
    await updateOutboxRow(row.opId, { status: "pending", resumableUri: null });
    return { uploaded: false, interrupted: true };
  }
  if (result.conflict) {
    const existingHash = result.metadata?.appProperties?.contentSha256;
    if (existingHash && existingHash !== row.contentSha256) {
      const ids = await generateAppDataIds(1);
      await updateOutboxRow(row.opId, {
        status: "pending",
        driveFileId: ids[0],
        fileName: `snapshots/${ids[0]}.json`,
        resumableUri: null,
      });
      return uploadSnapshotRow({
        ...row,
        driveFileId: ids[0],
        fileName: `snapshots/${ids[0]}.json`,
        resumableUri: null,
      });
    }
  }
  const text = await downloadFileText(row.driveFileId);
  const hash = await sha256Hex(text);
  if (hash !== row.contentSha256) {
    throw new Error("Uploaded snapshot failed hash confirmation.");
  }
  const validated = await parseAndValidateRemoteFile({
    bytes: text,
    expectedSha256: row.contentSha256,
    expectedFormat: DRIVE_FORMATS.snapshot,
    datasetId: row.datasetId,
  });
  if (!validated.ok) {
    throw new Error(validated.error);
  }
  await updateOutboxRow(row.opId, { status: "done", resumableUri: null, lastError: null });
  return {
    uploaded: true,
    snapshot: {
      valid: true,
      fileId: row.driveFileId,
      contentSha256: row.contentSha256,
      journalHeads: validated.payload.journalHeads || {},
      payload: validated.payload,
    },
  };
}

export async function resumeInterruptedSnapshotUpload() {
  const pending = (await listOutbox()).filter(
    (row) => row.kind === "upload-snapshot" && row.status !== "done" && row.content && row.driveFileId,
  );
  if (pending.length === 0) return null;
  return uploadSnapshotRow(pending[0]);
}

function shouldWriteSnapshot(cursors, { appliedDeletes = false, applied = 0 } = {}) {
  if (appliedDeletes) return true;
  if ((cursors.snapshotPackCount || 0) + applied >= SNAPSHOT_PACK_INTERVAL) return true;
  if (!cursors.lastSnapshotAt) {
    return (cursors.journalSeq || 0) > 0 || applied > 0;
  }
  const age = Date.now() - Date.parse(cursors.lastSnapshotAt);
  return Number.isFinite(age) && age >= SNAPSHOT_MAX_AGE_MS;
}

export async function maybeWriteRecoverySnapshot({
  appliedDeletes = false,
  applied = 0,
  force = false,
} = {}) {
  const cursors = await readSyncCursors();
  if (!cursors.joinedDataset || cursors.keepSeparate || !cursors.datasetId) {
    return { wrote: false };
  }

  const resumed = await resumeInterruptedSnapshotUpload();
  if (resumed?.interrupted) return { wrote: false, interrupted: true };

  if (!force && !resumed?.uploaded && !shouldWriteSnapshot(cursors, { appliedDeletes, applied })) {
    await writeSyncCursors({
      snapshotPackCount: (cursors.snapshotPackCount || 0) + applied,
    });
    return { wrote: false };
  }

  const snapshot = await buildDriveSnapshot(cursors.datasetId);
  const ids = await generateAppDataIds(1);
  const snapshotId = ids[0];
  const row = await putOutboxRow({
    opId: `snapshot-${cursors.datasetId}-${snapshotId}`,
    kind: "upload-snapshot",
    kindName: "snapshot",
    expectedFormat: DRIVE_FORMATS.snapshot,
    status: "pending",
    deviceId: cursors.deviceId,
    datasetId: cursors.datasetId,
    fileName: `snapshots/${snapshotId}.json`,
    driveFileId: snapshotId,
    contentSha256: snapshot.contentSha256,
    content: snapshot.text,
  });
  const uploaded = await uploadSnapshotRow(row);
  if (!uploaded.uploaded) return { wrote: false, interrupted: true };

  const files = await listAppDataFiles();
  const validated = await listValidatedSnapshots(cursors.datasetId, files);
  const valid = validated.filter((entry) => entry.valid);
  const confirmed = valid.find((entry) => entry.fileId === snapshotId);
  if (!confirmed) {
    throw new Error("The new recovery snapshot was not verified.");
  }

  const deletable = snapshotsSafeToDelete(valid, confirmed);
  for (const old of deletable) {
    if (valid.filter((entry) => entry.fileId !== old.fileId).length < 1) {
      continue;
    }
    await deleteSupersededSnapshot(old.fileId, { confirmedReplacementId: confirmed.fileId });
  }

  await writeSyncCursors({
    lastSnapshotAt: new Date().toISOString(),
    lastSnapshotHeads: confirmed.journalHeads,
    snapshotPackCount: 0,
  });
  return {
    wrote: true,
    snapshotId,
    kept: selectLatestValidSnapshots(
      (await listValidatedSnapshots(cursors.datasetId)).filter((entry) => entry.valid),
      2,
    ).map((entry) => entry.fileId),
    ordered: orderSnapshotsByJournalHeads(valid).map((entry) => entry.fileId),
  };
}
