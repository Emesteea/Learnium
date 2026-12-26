import {
  createAppDataFile,
  downloadFileText,
  generateAppDataIds,
  getFileMetadata,
  listAppDataFiles,
  recogniseDatasetIdentity,
} from "../drive/drive-adapter.js";
import { sha256Hex } from "./content-hash.js";
import { listOutbox, putOutboxRow, updateOutboxRow } from "./outbox.js";
import {
  buildDatasetIdentity,
  buildDeviceFile,
  buildDriveSnapshot,
  buildTombstonePack,
} from "./snapshot.js";
import { localHasLearningData, readLocalLearningState } from "./local-state.js";
import { readSyncCursors, writeSyncCursors } from "./sync-cursors.js";
import { parseAndValidateRemoteFile, DRIVE_FORMATS } from "./validate-remote.js";

async function confirmUploadedFile(fileId, expectedSha256, expectedFormat, datasetId) {
  const text = await downloadFileText(fileId);
  const actual = await sha256Hex(text);
  if (actual !== expectedSha256) {
    throw new Error(`Uploaded file ${fileId} failed hash confirmation.`);
  }
  const validated = await parseAndValidateRemoteFile({
    bytes: text,
    expectedSha256,
    expectedFormat,
    datasetId,
  });
  if (!validated.ok) {
    throw new Error(validated.error);
  }
  return validated;
}

async function uploadCreateOnly(row, content) {
  await updateOutboxRow(row.opId, { status: "in-flight" });
  const result = await createAppDataFile({
    fileId: row.driveFileId,
    name: row.fileName,
    content,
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
    throw new Error("Upload is incomplete and will resume.");
  }
  if (result.restart) {
    await updateOutboxRow(row.opId, { status: "pending", resumableUri: null });
    throw new Error("Upload session expired and will restart.");
  }
  if (result.conflict) {
    const existingHash = result.metadata?.appProperties?.contentSha256;
    if (existingHash && existingHash !== row.contentSha256) {
      throw new Error("A Drive file with this id exists with a different hash.");
    }
  }

  await confirmUploadedFile(
    row.driveFileId,
    row.contentSha256,
    row.expectedFormat,
    row.datasetId,
  );
  await updateOutboxRow(row.opId, {
    status: "done",
    resumableUri: null,
    lastError: null,
  });
}

async function ensurePublishPlan() {
  const existing = (await listOutbox()).filter((row) => row.kind === "create-dataset");
  if (existing.length > 0) {
    return existing;
  }

  const cursors = await readSyncCursors();
  const datasetId = crypto.randomUUID();
  const ids = await generateAppDataIds(4);
  const state = await readLocalLearningState();
  const snapshot = await buildDriveSnapshot(datasetId);
  const tombstones = await buildTombstonePack(
    datasetId,
    cursors.deviceId,
    state.tombstones || [],
  );
  const device = await buildDeviceFile(
    datasetId,
    cursors.deviceId,
    cursors.journalSeq,
  );

  const plan = [
    {
      opId: `publish-snapshot-${datasetId}`,
      kind: "create-dataset",
      kindName: "snapshot",
      expectedFormat: DRIVE_FORMATS.snapshot,
      status: "pending",
      deviceId: cursors.deviceId,
      datasetId,
      fileName: `snapshots/${datasetId}-initial.json`,
      driveFileId: ids[0],
      contentSha256: snapshot.contentSha256,
      content: snapshot.text,
    },
    {
      opId: `publish-tombstones-${datasetId}`,
      kind: "create-dataset",
      kindName: "tombstones",
      expectedFormat: DRIVE_FORMATS.tombstones,
      status: "pending",
      deviceId: cursors.deviceId,
      datasetId,
      fileName: `tombstones/${cursors.deviceId}-initial.json`,
      driveFileId: ids[1],
      contentSha256: tombstones.contentSha256,
      content: tombstones.text,
    },
    {
      opId: `publish-device-${datasetId}`,
      kind: "create-dataset",
      kindName: "device",
      expectedFormat: DRIVE_FORMATS.device,
      status: "pending",
      deviceId: cursors.deviceId,
      datasetId,
      fileName: `devices/${cursors.deviceId}.json`,
      driveFileId: ids[2],
      contentSha256: device.contentSha256,
      content: device.text,
    },
    {
      opId: `publish-identity-${datasetId}`,
      kind: "create-dataset",
      kindName: "dataset",
      expectedFormat: DRIVE_FORMATS.dataset,
      status: "pending",
      deviceId: cursors.deviceId,
      datasetId,
      fileName: `dataset/${datasetId}.json`,
      driveFileId: ids[3],
      snapshotFileId: ids[0],
      snapshotSha256: snapshot.contentSha256,
      contentSha256: null,
      content: null,
    },
  ];

  for (const row of plan) {
    await putOutboxRow(row);
  }
  await writeSyncCursors({ datasetId, syncStatus: "publishing" });
  return listOutbox().then((rows) => rows.filter((row) => row.kind === "create-dataset"));
}

export async function publishCompleteDataset() {
  const plan = await ensurePublishPlan();
  const ordered = [
    "snapshot",
    "tombstones",
    "device",
    "dataset",
  ];

  for (const kindName of ordered) {
    const row = plan.find((entry) => entry.kindName === kindName);
    if (!row || row.status === "done") continue;

    if (kindName === "dataset") {
      const prerequisites = plan.filter((entry) => entry.kindName !== "dataset");
      const refreshed = await listOutbox();
      const ready = prerequisites.every((entry) =>
        refreshed.find((item) => item.opId === entry.opId)?.status === "done",
      );
      if (!ready) {
        throw new Error("Dataset identity cannot be published before snapshot confirmation.");
      }
      const identity = await buildDatasetIdentity({
        datasetId: row.datasetId,
        deviceId: row.deviceId,
        snapshotId: row.snapshotFileId,
        snapshotSha256: row.snapshotSha256,
      });
      await updateOutboxRow(row.opId, {
        content: identity.text,
        contentSha256: identity.contentSha256,
      });
      row.content = identity.text;
      row.contentSha256 = identity.contentSha256;
    }

    try {
      await uploadCreateOnly(row, row.content);
    } catch (error) {
      await updateOutboxRow(row.opId, {
        status: "failed",
        lastError: error.message,
        attemptCount: (row.attemptCount || 0) + 1,
      });
      throw error;
    }
  }

  const files = await listAppDataFiles();
  const identities = recogniseDatasetIdentity(files);
  const datasetId = plan[0].datasetId;
  if (identities.count > 1) {
    await writeSyncCursors({
      syncStatus: "choose-dataset",
      pendingDatasetIds: identities.datasets.map((entry) => entry.datasetId),
      joinedDataset: false,
    });
    return { status: "choose-dataset", datasetId, identities };
  }

  const identity = identities.datasets.find((entry) => entry.datasetId === datasetId);
  if (!identity) {
    throw new Error("Dataset identity file was not confirmed.");
  }

  const cursors = await readSyncCursors();
  await writeSyncCursors({
    datasetId,
    joinedDataset: true,
    uploadedJournalSeq: cursors.journalSeq || 0,
    syncStatus: "idle",
    keepSeparate: false,
  });
  return { status: "joined", datasetId };
}

export async function resumeInterruptedPublish() {
  const pending = (await listOutbox()).filter(
    (row) => row.kind === "create-dataset" && row.status !== "done",
  );
  if (pending.length === 0) return null;
  return publishCompleteDataset();
}

export async function localDatabaseHasData() {
  return localHasLearningData(await readLocalLearningState());
}

export async function identityFileIsComplete(file) {
  if (!file?.id) return false;
  try {
    const metadata = await getFileMetadata(file.id);
    const text = await downloadFileText(file.id);
    const validated = await parseAndValidateRemoteFile({
      bytes: text,
      expectedSha256: metadata.appProperties?.contentSha256,
      expectedFormat: DRIVE_FORMATS.dataset,
      datasetId: metadata.appProperties?.datasetId,
    });
    if (!validated.ok) return false;
    const snapshotId = validated.payload.initialSnapshotId;
    if (!snapshotId) return false;
    const snapshotText = await downloadFileText(snapshotId);
    const snapshotHash = await sha256Hex(snapshotText);
    if (snapshotHash !== validated.payload.initialSnapshotSha256) return false;
    const snapshot = await parseAndValidateRemoteFile({
      bytes: snapshotText,
      expectedSha256: snapshotHash,
      expectedFormat: DRIVE_FORMATS.snapshot,
      datasetId: metadata.appProperties?.datasetId,
    });
    return snapshot.ok;
  } catch {
    return false;
  }
}
