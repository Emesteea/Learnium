import {
  createAppDataFile,
  downloadFileText,
  generateAppDataIds,
  listAppDataFiles,
} from "../drive/drive-adapter.js";
import { buildDeviceFile } from "./snapshot.js";
import { applyJournalPack, applySnapshotStores, applyTombstonePack } from "./apply-remote.js";
import { sha256Hex } from "./content-hash.js";
import { identityFileIsComplete } from "./dataset-publish.js";
import { recoverFromValidatedHistory } from "./recovery.js";
import { readSyncCursors, writeSyncCursors } from "./sync-cursors.js";
import { DRIVE_FORMATS, parseAndValidateRemoteFile } from "./validate-remote.js";

export async function restoreRemoteDataset(datasetId, { joinWithoutReplacing = false } = {}) {
  const files = await listAppDataFiles();
  const identityFile = files.find(
    (file) =>
      file.appProperties?.learniumKind === "dataset" &&
      file.appProperties?.datasetId === datasetId,
  );
  if (!identityFile) {
    await writeSyncCursors({ syncStatus: "degraded" });
    throw new Error("Remote dataset identity is incomplete or corrupt.");
  }
  if (!(await identityFileIsComplete(identityFile))) {
    const recovered = await recoverFromValidatedHistory(datasetId);
    if (recovered.recovered) {
      return { status: "joined", datasetId, recovered: true };
    }
    await writeSyncCursors({ syncStatus: "degraded" });
    throw new Error("Remote dataset identity is incomplete or corrupt.");
  }

  const identityText = await downloadFileText(identityFile.id);
  const identity = await parseAndValidateRemoteFile({
    bytes: identityText,
    expectedSha256: identityFile.appProperties?.contentSha256,
    expectedFormat: DRIVE_FORMATS.dataset,
    datasetId,
  });
  if (!identity.ok) {
    await writeSyncCursors({ syncStatus: "degraded" });
    throw new Error(identity.error);
  }

  const snapshotText = await downloadFileText(identity.payload.initialSnapshotId);
  const snapshotHash = await sha256Hex(snapshotText);
  if (snapshotHash !== identity.payload.initialSnapshotSha256) {
    await writeSyncCursors({ syncStatus: "degraded" });
    throw new Error("Remote snapshot hash does not match the identity file.");
  }
  const snapshot = await parseAndValidateRemoteFile({
    bytes: snapshotText,
    expectedSha256: snapshotHash,
    expectedFormat: DRIVE_FORMATS.snapshot,
    datasetId,
  });
  if (!snapshot.ok) {
    await writeSyncCursors({ syncStatus: "degraded" });
    throw new Error(snapshot.error);
  }

  await applySnapshotStores(snapshot.payload, { joinWithoutReplacing });

  const journalFiles = files
    .filter(
      (file) =>
        file.appProperties?.learniumKind === "journal" &&
        file.appProperties?.datasetId === datasetId,
    )
    .sort((left, right) => String(left.name).localeCompare(String(right.name)));

  for (const file of journalFiles) {
    const text = await downloadFileText(file.id);
    const validated = await parseAndValidateRemoteFile({
      bytes: text,
      expectedSha256: file.appProperties?.contentSha256,
      expectedFormat: DRIVE_FORMATS.journal,
      datasetId,
    });
    if (!validated.ok) {
      await writeSyncCursors({ syncStatus: "degraded" });
      throw new Error(validated.error);
    }
    await applyJournalPack(validated.payload, { fileId: file.id, joinWithoutReplacing });
  }

  const tombstoneFiles = files.filter(
    (file) =>
      file.appProperties?.learniumKind === "tombstones" &&
      file.appProperties?.datasetId === datasetId,
  );
  for (const file of tombstoneFiles) {
    const text = await downloadFileText(file.id);
    const validated = await parseAndValidateRemoteFile({
      bytes: text,
      expectedSha256: file.appProperties?.contentSha256,
      expectedFormat: DRIVE_FORMATS.tombstones,
      datasetId,
    });
    if (!validated.ok) {
      await writeSyncCursors({ syncStatus: "degraded" });
      throw new Error(validated.error);
    }
    await applyTombstonePack(validated.payload, { fileId: file.id });
  }

  const cursors = await readSyncCursors();
  const existingDevice = files.find(
    (file) =>
      file.appProperties?.learniumKind === "device" &&
      file.appProperties?.deviceId === cursors.deviceId,
  );
  if (!existingDevice) {
    const ids = await generateAppDataIds(1);
    const device = await buildDeviceFile(
      datasetId,
      cursors.deviceId,
      cursors.journalSeq,
    );
    await createAppDataFile({
      fileId: ids[0],
      name: `devices/${cursors.deviceId}.json`,
      content: device.text,
      kind: "device",
      datasetId,
      deviceId: cursors.deviceId,
      contentSha256: device.contentSha256,
      writerDeviceId: cursors.deviceId,
    });
  }

  await writeSyncCursors({
    datasetId,
    joinedDataset: true,
    uploadedJournalSeq: cursors.journalSeq || 0,
    syncStatus: "idle",
    keepSeparate: false,
  });
  return { status: "joined", datasetId };
}
