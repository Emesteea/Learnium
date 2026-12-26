import { sha256Hex, stableJson } from "./content-hash.js";
import { localHasLearningData, readLocalLearningState } from "./local-state.js";
import { readSyncCursors } from "./sync-cursors.js";

export async function buildDriveSnapshot(datasetId, journalHeads = null) {
  const cursors = await readSyncCursors();
  const stores = await readLocalLearningState();
  const heads = {
    ...(cursors.remoteJournalHeads || {}),
    [cursors.deviceId]: cursors.journalSeq || 0,
    ...(journalHeads || {}),
  };
  const payload = {
    format: "learnium-drive-snapshot",
    datasetId,
    schemaVersion: 4,
    createdAt: new Date().toISOString(),
    createdByDeviceId: cursors.deviceId,
    journalHeads: heads,
    stores: {
      challenges: stores.challenges || [],
      modules: stores.modules || [],
      settings: stores.settings || [],
      chessEntries: stores.chessEntries || [],
      glEntries: stores.glEntries || [],
      tombstones: stores.tombstones || [],
      ...Object.fromEntries(
        Object.entries(stores).filter(
          ([storeName]) =>
            ![
              "challenges",
              "modules",
              "settings",
              "chessEntries",
              "glEntries",
              "tombstones",
              "changeJournal",
              "syncMeta",
            ].includes(storeName),
        ),
      ),
    },
  };
  const text = stableJson(payload);
  return {
    payload,
    text,
    contentSha256: await sha256Hex(text),
    empty: !localHasLearningData(stores),
  };
}

export async function buildTombstonePack(datasetId, deviceId, tombstones) {
  const payload = {
    format: "learnium-drive-tombstones",
    datasetId,
    schemaVersion: 4,
    deviceId,
    packId: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    tombstones: tombstones || [],
  };
  const text = stableJson(payload);
  return {
    payload,
    text,
    contentSha256: await sha256Hex(text),
  };
}

export async function buildJournalPack(datasetId, deviceId, entries) {
  const fromSeq = entries[0]?.seq ?? 0;
  const toSeq = entries[entries.length - 1]?.seq ?? 0;
  const payload = {
    format: "learnium-drive-journal",
    datasetId,
    schemaVersion: 4,
    deviceId,
    fromSeq,
    toSeq,
    createdAt: new Date().toISOString(),
    entries,
  };
  const text = stableJson(payload);
  return {
    payload,
    text,
    contentSha256: await sha256Hex(text),
    fromSeq,
    toSeq,
  };
}

export async function buildDeviceFile(datasetId, deviceId, lastJournalSeq) {
  const payload = {
    format: "learnium-drive-device",
    datasetId,
    schemaVersion: 4,
    deviceId,
    lastJournalSeq: lastJournalSeq || 0,
    lastSeenAt: new Date().toISOString(),
    appVersion: "1.0.0",
  };
  const text = stableJson(payload);
  return {
    payload,
    text,
    contentSha256: await sha256Hex(text),
  };
}

export async function buildDatasetIdentity({
  datasetId,
  deviceId,
  snapshotId,
  snapshotSha256,
}) {
  const payload = {
    format: "learnium-drive-dataset",
    datasetId,
    schemaVersion: 4,
    createdAt: new Date().toISOString(),
    createdByDeviceId: deviceId,
    initialSnapshotId: snapshotId,
    initialSnapshotSha256: snapshotSha256,
  };
  const text = stableJson(payload);
  return {
    payload,
    text,
    contentSha256: await sha256Hex(text),
  };
}
