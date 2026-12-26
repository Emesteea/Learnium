import { downloadFileText, listAppDataFiles } from "../drive/drive-adapter.js";
import { applyJournalPack, applySnapshotStores, applyTombstonePack } from "./apply-remote.js";
import { sha256Hex } from "./content-hash.js";
import { localHasLearningData, readLocalLearningState } from "./local-state.js";
import { listValidatedSnapshots } from "./recovery-snapshots.js";
import {
  checkPackContinuity,
  compareJournalHeads,
  orderSnapshotsByJournalHeads,
} from "./snapshot-order.js";
import { readSyncCursors, writeSyncCursors } from "./sync-cursors.js";
import { DRIVE_FORMATS, parseAndValidateRemoteFile } from "./validate-remote.js";

async function downloadValidated(file, expectedFormat, datasetId) {
  const text = await downloadFileText(file.id);
  const hash = await sha256Hex(text);
  const declared = file.appProperties?.contentSha256 || "";
  if (!declared || declared !== hash) {
    return { ok: false, error: `${file.name}: hash does not match.`, file };
  }
  const validated = await parseAndValidateRemoteFile({
    bytes: text,
    expectedSha256: declared,
    expectedFormat,
    datasetId,
  });
  if (!validated.ok) {
    return { ok: false, error: `${file.name}: ${validated.error}`, file };
  }
  return { ok: true, payload: validated.payload, file, text };
}

function packsAfterSnapshot(packs, snapshotHeads) {
  return packs.filter((pack) => {
    const deviceId = pack.payload.deviceId;
    const head = Number(snapshotHeads?.[deviceId] || 0);
    return Number(pack.payload.toSeq || 0) > head;
  });
}

function packRangeFromName(file) {
  const match = String(file?.name || "").match(/^journal\/(.+)-(\d+)-(\d+)\.json$/);
  if (!match) return null;
  return { deviceId: match[1], fromSeq: Number(match[2]), toSeq: Number(match[3]) };
}

function invalidPackCovered(file, snapshotHeads) {
  const range = packRangeFromName(file);
  if (!range) return false;
  return range.toSeq <= Number(snapshotHeads?.[range.deviceId] || 0);
}

export async function reconstructRemoteHistory(datasetId, files = null) {
  const listed = files || (await listAppDataFiles());
  const identityFile = listed.find(
    (file) =>
      file.appProperties?.learniumKind === "dataset" &&
      file.appProperties?.datasetId === datasetId,
  );
  if (!identityFile) {
    return { ok: false, error: "The dataset identity file is missing." };
  }
  const identity = await downloadValidated(identityFile, DRIVE_FORMATS.dataset, datasetId);
  if (!identity.ok) return identity;

  const snapshots = await listValidatedSnapshots(datasetId, listed);
  const validSnapshots = orderSnapshotsByJournalHeads(snapshots.filter((entry) => entry.valid));
  if (validSnapshots.length === 0) {
    return { ok: false, error: "No validated recovery snapshot is available." };
  }

  const journalFiles = listed
    .filter(
      (file) =>
        file.appProperties?.learniumKind === "journal" &&
        file.appProperties?.datasetId === datasetId,
    )
    .sort((left, right) => String(left.name).localeCompare(String(right.name)));
  const tombstoneFiles = listed.filter(
    (file) =>
      file.appProperties?.learniumKind === "tombstones" &&
      file.appProperties?.datasetId === datasetId,
  );

  const journals = [];
  for (const file of journalFiles) {
    const validated = await downloadValidated(file, DRIVE_FORMATS.journal, datasetId);
    if (!validated.ok) {
      journals.push({ file, invalid: true, error: validated.error });
      continue;
    }
    journals.push({ file, payload: validated.payload, invalid: false });
  }

  const tombstones = [];
  for (const file of tombstoneFiles) {
    const validated = await downloadValidated(file, DRIVE_FORMATS.tombstones, datasetId);
    if (!validated.ok) {
      return { ok: false, error: validated.error };
    }
    tombstones.push({ file, payload: validated.payload });
  }

  for (const snapshot of validSnapshots) {
    const laterValid = packsAfterSnapshot(
      journals.filter((pack) => !pack.invalid),
      snapshot.journalHeads,
    );
    const uncoveredInvalid = journals.filter(
      (pack) => pack.invalid && !invalidPackCovered(pack.file, snapshot.journalHeads),
    );
    const continuity = checkPackContinuity(snapshot.journalHeads, laterValid);
    if (continuity || uncoveredInvalid.length > 0) {
      continue;
    }
    return {
      ok: true,
      identity: identity.payload,
      snapshot,
      journals: laterValid,
      tombstones,
      skippedInvalid: journals.filter((pack) => pack.invalid),
    };
  }

  const newest = validSnapshots[0];
  const continuity = checkPackContinuity(
    newest.journalHeads,
    packsAfterSnapshot(
      journals.filter((pack) => !pack.invalid),
      newest.journalHeads,
    ),
  );
  return {
    ok: false,
    error:
      continuity ||
      "Remote history is incomplete or corrupt, and no validated snapshot covers the gap.",
    snapshots: validSnapshots.map((entry) => entry.fileId),
    relation: validSnapshots[1]
      ? compareJournalHeads(validSnapshots[0].journalHeads, validSnapshots[1].journalHeads)
      : "equal",
  };
}

export async function recoverFromValidatedHistory(datasetId) {
  const local = await readLocalLearningState();
  const localHasData = localHasLearningData(local);
  const reconstructed = await reconstructRemoteHistory(datasetId);
  if (!reconstructed.ok) {
    await writeSyncCursors({
      syncStatus: "degraded",
      lastSyncError: reconstructed.error,
    });
    return { recovered: false, error: reconstructed.error, localPreserved: true };
  }

  await applySnapshotStores(reconstructed.snapshot.payload, {
    joinWithoutReplacing: localHasData,
  });
  for (const pack of reconstructed.journals) {
    await applyJournalPack(pack.payload, {
      fileId: pack.file.id,
      joinWithoutReplacing: localHasData,
    });
  }
  for (const pack of reconstructed.tombstones) {
    await applyTombstonePack(pack.payload, { fileId: pack.file.id });
  }

  const cursors = await readSyncCursors();
  await writeSyncCursors({
    datasetId,
    joinedDataset: true,
    syncStatus: "idle",
    lastSyncError: null,
    lastSnapshotHeads: reconstructed.snapshot.journalHeads,
    remoteJournalHeads: {
      ...(cursors.remoteJournalHeads || {}),
      ...reconstructed.snapshot.journalHeads,
    },
  });
  return {
    recovered: true,
    snapshotId: reconstructed.snapshot.fileId,
    localPreserved: true,
    skippedInvalid: reconstructed.skippedInvalid?.length || 0,
  };
}
