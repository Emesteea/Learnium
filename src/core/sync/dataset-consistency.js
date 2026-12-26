import {
  downloadFileBytes,
  getFileMetadata,
  listAppDataFiles,
} from "../drive/drive-adapter.js";
import { DRIVE_ERROR_CODES, isDriveError } from "../drive/drive-errors.js";
import { getAccessToken, getGoogleAuthStatus } from "../drive/google-auth.js";
import { getLearniumDatabase, isStorageStale } from "../database/learnium-db.js";
import { runTransaction } from "../database/idb.js";
import { sha256Hex } from "./content-hash.js";
import { EXPECTED_DATASET_ID } from "./drive-dataset-diagnostic.js";
import { readSyncCursors } from "./sync-cursors.js";
import { DRIVE_FORMATS, parseAndValidateRemoteFile } from "./validate-remote.js";

export const CONSISTENCY_STATUSES = Object.freeze([
  "PASS",
  "DIFFERENCES FOUND",
  "BLOCKED",
  "NOT TESTED",
]);

const SCHEMA_VERSION = 4;
const EXCLUDED_METADATA = Object.freeze([
  "Drive file ids, hashes, and transport metadata",
  "Access tokens and authorisation state",
  "syncStatus, lastSyncAt, lastSyncError, startPageToken, and syncLeaseUntil",
  "tombstoneId values, because apply can mint a new tombstone id for the same deletion",
  "module updatedAt and availability, because local discovery rewrites those fields",
  "Full learning payloads; the report keeps ids, revisions, and counts only",
]);

let lastReport = null;
let localStateReader = null;

export function setConsistencyLocalStateReaderForTests(reader) {
  localStateReader = reader;
}

export function resetDatasetConsistencyForTests() {
  lastReport = null;
  localStateReader = null;
}

export function getLastConsistencyReport() {
  return lastReport;
}

function isAuthError(error) {
  return isDriveError(error) && error.code === DRIVE_ERROR_CODES.AUTH;
}

function blocked(reason, extra = {}) {
  lastReport = {
    expectedDatasetId: EXPECTED_DATASET_ID,
    status: "BLOCKED",
    explanations: [reason],
    excludedMetadata: [...EXCLUDED_METADATA],
    counts: emptyCounts(),
    items: [],
    ...extra,
  };
  return lastReport;
}

function emptyCounts() {
  return {
    Identical: 0,
    "Local-only": 0,
    "Remote-only": 0,
    Different: 0,
    "Deletion/tombstone differences": 0,
    Unresolved: 0,
  };
}

function listedByName(files, name) {
  return (files || []).filter((file) => file?.name === name);
}

function listedById(files, fileId) {
  return (files || []).filter((file) => file?.id === fileId);
}

async function downloadValidated(file, expectedFormat, datasetId) {
  const metadata = await getFileMetadata(file.id);
  const bytes = await downloadFileBytes(file.id);
  const actualSha256 = await sha256Hex(bytes);
  const declared = metadata?.appProperties?.contentSha256 || file.appProperties?.contentSha256 || "";
  if (!declared || declared !== actualSha256) {
    throw new Error(`${file.name || file.id} hash does not match appProperties.contentSha256.`);
  }
  const validated = await parseAndValidateRemoteFile({
    bytes,
    expectedSha256: declared,
    expectedFormat,
    datasetId,
    schemaVersion: SCHEMA_VERSION,
  });
  if (!validated.ok) {
    throw new Error(`${file.name || file.id}: ${validated.error}`);
  }
  if (Number(validated.payload.schemaVersion) !== SCHEMA_VERSION) {
    throw new Error(`${file.name || file.id} schemaVersion is not ${SCHEMA_VERSION}.`);
  }
  if (validated.payload.datasetId !== datasetId) {
    throw new Error(`${file.name || file.id} datasetId does not match.`);
  }
  return validated.payload;
}

function emptyRemoteState() {
  return {
    challenges: new Map(),
    modules: new Map(),
    settings: new Map(),
    chessEntries: new Map(),
    glEntries: new Map(),
    unknown: new Map(),
    tombstones: new Map(),
    journals: [],
    applied: new Set(),
    unresolved: [],
  };
}

function tombstoneKey(entityType, entityId) {
  return `${entityType}:${entityId}`;
}

function putRows(map, rows, keyName) {
  for (const row of rows || []) {
    if (row?.[keyName] != null) map.set(row[keyName], row);
  }
}

function loadSnapshot(state, snapshot) {
  const stores = snapshot.stores || {};
  putRows(state.challenges, stores.challenges, "challengeId");
  putRows(state.modules, stores.modules, "systemId");
  putRows(state.settings, stores.settings, "key");
  putRows(state.chessEntries, stores.chessEntries, "recordId");
  putRows(state.glEntries, stores.glEntries, "recordId");
  for (const tombstone of stores.tombstones || []) {
    state.tombstones.set(tombstoneKey(tombstone.entityType, tombstone.entityId), tombstone);
  }
  for (const [storeName, rows] of Object.entries(stores)) {
    if (
      [
        "challenges",
        "modules",
        "settings",
        "chessEntries",
        "glEntries",
        "tombstones",
        "changeJournal",
        "syncMeta",
      ].includes(storeName)
    ) {
      continue;
    }
    const map = new Map();
    putRows(map, rows, rows?.[0]?.recordId != null ? "recordId" : "id");
    state.unknown.set(storeName, map);
  }
}

function storeMap(state, entry) {
  if (entry.entityType === "challenge") return state.challenges;
  if (entry.systemId === "chess" || entry.storeName === "chessEntries") return state.chessEntries;
  if (entry.systemId === "general-learning" || entry.storeName === "glEntries") {
    return state.glEntries;
  }
  const storeName = entry.storeName || `${entry.systemId || "unknown"}Entries`;
  if (!state.unknown.has(storeName)) state.unknown.set(storeName, new Map());
  return state.unknown.get(storeName);
}

function entityKey(entry) {
  return entry.entityType === "challenge" ? entry.entityId : entry.entityId;
}

function payloadsDiffer(left, right) {
  return JSON.stringify(left ?? null) !== JSON.stringify(right ?? null);
}

function applyJournalEntry(state, entry) {
  const appliedId = `${entry.deviceId}:${entry.journalId}`;
  if (state.applied.has(appliedId)) return;
  state.applied.add(appliedId);
  state.journals.push({
    journalId: entry.journalId,
    seq: entry.seq,
    deviceId: entry.deviceId,
    operation: entry.operation,
    entityType: entry.entityType,
    entityId: entry.entityId,
    revision: entry.revision,
  });

  const key = tombstoneKey(entry.entityType, entry.entityId);
  const tombstone = state.tombstones.get(key);
  const map = storeMap(state, entry);
  const local = map.get(entityKey(entry));

  if (entry.operation === "delete") {
    if (!local) {
      if (!tombstone) {
        state.tombstones.set(key, {
          entityType: entry.entityType,
          entityId: entry.entityId,
          challengeId: entry.challengeId,
          systemId: entry.systemId,
          deletedRevision: entry.revision,
        });
      }
      return;
    }
    if ((local.revision || 0) > (entry.revision || 0)) {
      state.unresolved.push({
        kind: "journal-delete",
        entityType: entry.entityType,
        entityId: entry.entityId,
        localRevision: local.revision,
        remoteRevision: entry.revision,
      });
      return;
    }
    map.delete(entityKey(entry));
    if (entry.entityType === "challenge") {
      for (const recordMap of [state.chessEntries, state.glEntries, ...state.unknown.values()]) {
        for (const [recordId, record] of [...recordMap.entries()]) {
          if (record.challengeId === entry.entityId) {
            recordMap.delete(recordId);
            state.tombstones.set(tombstoneKey("module-record", recordId), {
              entityType: "module-record",
              entityId: recordId,
              challengeId: record.challengeId,
              systemId: record.systemId,
              deletedRevision: record.revision,
            });
          }
        }
      }
    }
    state.tombstones.set(key, {
      entityType: entry.entityType,
      entityId: entry.entityId,
      challengeId: entry.challengeId,
      systemId: entry.systemId,
      deletedRevision: entry.revision,
    });
    return;
  }

  if (tombstone) return;

  if (entry.entityType === "module-record" && !state.challenges.has(entry.challengeId)) {
    return;
  }

  const remote = entry.payload;
  if (!remote) {
    state.unresolved.push({
      kind: "missing-payload",
      entityType: entry.entityType,
      entityId: entry.entityId,
    });
    return;
  }
  if (!local) {
    map.set(entityKey(entry), remote);
    return;
  }
  if (!payloadsDiffer(local, remote)) return;
  if ((local.revision || 0) === (remote.revision || 0) - 1) {
    map.set(entityKey(entry), remote);
    return;
  }
  if ((local.revision || 0) >= (remote.revision || 0)) return;
  state.unresolved.push({
    kind: "journal-update",
    entityType: entry.entityType,
    entityId: entry.entityId,
    localRevision: local.revision,
    remoteRevision: remote.revision,
  });
}

function applyTombstone(state, tombstone) {
  const key = tombstoneKey(tombstone.entityType, tombstone.entityId);
  const map =
    tombstone.entityType === "challenge"
      ? state.challenges
      : tombstone.systemId === "chess"
        ? state.chessEntries
        : tombstone.systemId === "general-learning"
          ? state.glEntries
          : state.unknown.get(tombstone.storeName) || state.chessEntries;
  const live =
    tombstone.entityType === "challenge"
      ? state.challenges.get(tombstone.entityId)
      : state.chessEntries.get(tombstone.entityId) ||
        state.glEntries.get(tombstone.entityId) ||
        [...state.unknown.values()].map((entry) => entry.get(tombstone.entityId)).find(Boolean);

  if (!live) {
    if (!state.tombstones.has(key)) state.tombstones.set(key, tombstone);
    return;
  }
  if ((live.revision || 0) > (tombstone.deletedRevision || 0)) {
    state.unresolved.push({
      kind: "tombstone-conflict",
      entityType: tombstone.entityType,
      entityId: tombstone.entityId,
      localRevision: live.revision,
      remoteRevision: tombstone.deletedRevision,
    });
    return;
  }
  if (tombstone.entityType === "challenge") {
    state.challenges.delete(tombstone.entityId);
  } else {
    state.chessEntries.delete(tombstone.entityId);
    state.glEntries.delete(tombstone.entityId);
    for (const unknown of state.unknown.values()) unknown.delete(tombstone.entityId);
  }
  state.tombstones.set(key, tombstone);
  void map;
}

function checkJournalContinuity(snapshot, packs) {
  const heads = { ...(snapshot.journalHeads || {}) };
  const byDevice = new Map();
  for (const pack of packs) {
    const deviceId = pack.payload.deviceId;
    if (!byDevice.has(deviceId)) byDevice.set(deviceId, []);
    byDevice.get(deviceId).push(pack);
  }

  for (const [deviceId, devicePacks] of byDevice) {
    const ordered = [...devicePacks].sort((left, right) => {
      const leftSeq = Number(left.payload.fromSeq || 0);
      const rightSeq = Number(right.payload.fromSeq || 0);
      return leftSeq - rightSeq;
    });
    let expected = Number(heads[deviceId] ?? 0) + 1;
    if (heads[deviceId] == null && ordered[0]) {
      expected = Number(ordered[0].payload.fromSeq || 1);
    }
    for (const pack of ordered) {
      const fromSeq = Number(pack.payload.fromSeq || 0);
      const toSeq = Number(pack.payload.toSeq || 0);
      if (fromSeq !== expected) {
        return `Journal history for device ${deviceId} is not contiguous at seq ${expected}.`;
      }
      const entries = [...(pack.payload.entries || [])].sort((left, right) => left.seq - right.seq);
      if (entries.length && (entries[0].seq !== fromSeq || entries[entries.length - 1].seq !== toSeq)) {
        return `Journal pack ${pack.file.name} seq range does not match its entries.`;
      }
      expected = toSeq + 1;
    }
  }
  return null;
}

async function readDefaultLocalState() {
  if (isStorageStale()) {
    throw new Error("Learnium storage changed in another tab. Reload this page to continue.");
  }
  const db = getLearniumDatabase();
  const storeNames = [...db.objectStoreNames];
  const stores = await runTransaction(db, storeNames, "readonly", (ctx, helpers) => {
    const snapshot = {};
    const readNext = (index) => {
      if (index >= storeNames.length) {
        helpers.succeed(snapshot);
        return;
      }
      const storeName = storeNames[index];
      helpers.request(ctx.store(storeName).getAll(), (rows) => {
        snapshot[storeName] = rows;
        readNext(index + 1);
      });
    };
    readNext(0);
  });
  const cursors = await readSyncCursors();
  return { stores, cursors };
}

function normaliseChallenge(row) {
  return {
    id: row.challengeId,
    revision: row.revision ?? null,
    systemId: row.systemId ?? null,
    status: row.status ?? null,
    title: row.title ?? null,
    description: row.description ?? null,
  };
}

function normaliseRecord(row) {
  return {
    id: row.recordId,
    revision: row.revision ?? null,
    challengeId: row.challengeId ?? null,
    systemId: row.systemId ?? null,
    kind: row.kind ?? null,
    payload: row.payload ?? row.text ?? row.note ?? null,
  };
}

function normaliseModule(row) {
  return {
    id: row.systemId,
    schemaVersion: row.schemaVersion ?? null,
    storeNames: [...(row.storeNames || [])].sort(),
  };
}

function normaliseSetting(row) {
  return { id: row.key, value: row.value ?? null };
}

function normaliseTombstone(row) {
  return {
    id: tombstoneKey(row.entityType, row.entityId),
    entityType: row.entityType,
    entityId: row.entityId,
    deletedRevision: row.deletedRevision ?? null,
  };
}

function normaliseJournal(row) {
  return {
    id: `${row.deviceId}:${row.journalId}`,
    seq: row.seq ?? null,
    deviceId: row.deviceId ?? null,
    operation: row.operation ?? null,
    entityType: row.entityType ?? null,
    entityId: row.entityId ?? null,
    revision: row.revision ?? null,
  };
}

function compareMaps(kind, localRows, remoteRows, normalise) {
  const items = [];
  const local = new Map((localRows || []).map((row) => [normalise(row).id, normalise(row)]));
  const remote = new Map((remoteRows || []).map((row) => [normalise(row).id, normalise(row)]));
  const ids = new Set([...local.keys(), ...remote.keys()]);
  for (const id of ids) {
    const left = local.get(id);
    const right = remote.get(id);
    if (left && right && JSON.stringify(left) === JSON.stringify(right)) {
      items.push({
        kind,
        id,
        classification: "Identical",
        localRevision: left.revision ?? left.deletedRevision ?? left.seq ?? null,
        remoteRevision: right.revision ?? right.deletedRevision ?? right.seq ?? null,
      });
    } else if (left && !right) {
      items.push({
        kind,
        id,
        classification: "Local-only",
        localRevision: left.revision ?? left.deletedRevision ?? left.seq ?? null,
        remoteRevision: null,
      });
    } else if (!left && right) {
      items.push({
        kind,
        id,
        classification: "Remote-only",
        localRevision: null,
        remoteRevision: right.revision ?? right.deletedRevision ?? right.seq ?? null,
      });
    } else {
      items.push({
        kind,
        id,
        classification: "Different",
        localRevision: left.revision ?? left.deletedRevision ?? left.seq ?? null,
        remoteRevision: right.revision ?? right.deletedRevision ?? right.seq ?? null,
      });
    }
  }
  return items;
}

function compareTombstones(localRows, remoteRows, localLiveIds, remoteLiveIds) {
  const items = compareMaps("tombstone", localRows, remoteRows, normaliseTombstone);
  for (const item of items) {
    if (item.classification !== "Identical") {
      item.classification = "Deletion/tombstone differences";
    }
  }
  for (const id of localLiveIds) {
    if (remoteRows.some((row) => row.entityId === id) && !localRows.some((row) => row.entityId === id)) {
      items.push({
        kind: "tombstone",
        id,
        classification: "Deletion/tombstone differences",
        localRevision: null,
        remoteRevision: null,
      });
    }
  }
  for (const id of remoteLiveIds) {
    if (localRows.some((row) => row.entityId === id) && !remoteRows.some((row) => row.entityId === id)) {
      items.push({
        kind: "tombstone",
        id,
        classification: "Deletion/tombstone differences",
        localRevision: null,
        remoteRevision: null,
      });
    }
  }
  return items;
}

function compareJournals(localStores, remote, cursors, snapshot) {
  const items = [];
  const snapshotHead = Number(snapshot?.journalHeads?.[cursors.deviceId] || 0);
  const localOwn = (localStores.changeJournal || []).filter(
    (row) =>
      (!cursors.deviceId || row.deviceId === cursors.deviceId) &&
      Number(row.seq || 0) > snapshotHead,
  );
  const remoteOwn = remote.journals.filter(
    (row) => !cursors.deviceId || row.deviceId === cursors.deviceId,
  );
  items.push(...compareMaps("journal", localOwn, remoteOwn, normaliseJournal));

  const applied = new Set(
    (localStores.appliedRemote || []).map((row) => `${row.deviceId}:${row.journalId}`),
  );
  for (const row of remote.journals.filter((entry) => entry.deviceId !== cursors.deviceId)) {
    const id = `${row.deviceId}:${row.journalId}`;
    items.push({
      kind: "journal",
      id,
      classification: applied.has(id) ? "Identical" : "Remote-only",
      localRevision: applied.has(id) ? row.revision ?? row.seq ?? null : null,
      remoteRevision: row.revision ?? row.seq ?? null,
    });
  }
  return items;
}

function countItems(items) {
  const counts = emptyCounts();
  for (const item of items) {
    counts[item.classification] = (counts[item.classification] || 0) + 1;
  }
  return counts;
}

export function formatConsistencyReport(report) {
  if (!report) return "No consistency report yet.";
  const lines = [
    `Expected dataset ID: ${report.expectedDatasetId}`,
    `Status: ${report.status}`,
    "",
  ];
  for (const explanation of report.explanations || []) {
    lines.push(`- ${explanation}`);
  }
  lines.push("");
  lines.push("Counts:");
  for (const [name, value] of Object.entries(report.counts || {})) {
    lines.push(`- ${name}: ${value}`);
  }
  lines.push("");
  lines.push("Items:");
  for (const item of report.items || []) {
    lines.push(
      `- ${item.kind} ${item.id}: ${item.classification}; local r${item.localRevision ?? "—"} · remote r${item.remoteRevision ?? "—"}`,
    );
  }
  lines.push("");
  lines.push("Excluded metadata:");
  for (const item of report.excludedMetadata || []) {
    lines.push(`- ${item}`);
  }
  return lines.join("\n");
}

export function exportConsistencyReport(report = lastReport) {
  if (!report) return null;
  return {
    expectedDatasetId: report.expectedDatasetId,
    status: report.status,
    explanations: report.explanations,
    counts: report.counts,
    items: report.items,
    excludedMetadata: report.excludedMetadata,
    reconstructedFrom: report.reconstructedFrom || null,
  };
}

export async function runDatasetConsistencyComparison() {
  const auth = getGoogleAuthStatus();
  if (!getAccessToken()) {
    return blocked(
      auth.expired
        ? "Google Drive authorisation expired. Reconnect in this browser, then run the comparison again."
        : "Google Drive is not connected in this browser session. The comparison reuses the in-memory token and cannot use another session’s token.",
    );
  }

  let local;
  try {
    local = localStateReader ? await localStateReader() : await readDefaultLocalState();
  } catch (error) {
    return blocked(error.message || "The local database is unavailable or stale.");
  }

  let files;
  try {
    files = await listAppDataFiles();
  } catch (error) {
    if (isAuthError(error)) {
      return blocked(error.message || "Google Drive authorisation expired during listing.");
    }
    return blocked(error.message || "appDataFolder could not be listed.");
  }

  try {
    const identityMatches = listedByName(files, `dataset/${EXPECTED_DATASET_ID}.json`);
    if (identityMatches.length !== 1) {
      return blocked("The expected dataset identity file could not be uniquely identified.");
    }
    const identity = await downloadValidated(
      identityMatches[0],
      DRIVE_FORMATS.dataset,
      EXPECTED_DATASET_ID,
    );
    const snapshotMatches = listedById(files, identity.initialSnapshotId);
    if (snapshotMatches.length !== 1) {
      return blocked("The initial snapshot named by the identity file was not found.");
    }
    const snapshot = await downloadValidated(
      snapshotMatches[0],
      DRIVE_FORMATS.snapshot,
      EXPECTED_DATASET_ID,
    );
    const snapshotBytes = await downloadFileBytes(snapshotMatches[0].id);
    if ((await sha256Hex(snapshotBytes)) !== identity.initialSnapshotSha256) {
      return blocked("The initial snapshot hash does not match the identity file.");
    }

    const journalFiles = files
      .filter(
        (file) =>
          file.appProperties?.learniumKind === "journal" &&
          file.appProperties?.datasetId === EXPECTED_DATASET_ID,
      )
      .sort((left, right) => String(left.name).localeCompare(String(right.name)));
    const tombstoneFiles = files.filter(
      (file) =>
        file.appProperties?.learniumKind === "tombstones" &&
        file.appProperties?.datasetId === EXPECTED_DATASET_ID,
    );

    const journalPacks = [];
    for (const file of journalFiles) {
      journalPacks.push({
        file,
        payload: await downloadValidated(file, DRIVE_FORMATS.journal, EXPECTED_DATASET_ID),
      });
    }
    const continuityError = checkJournalContinuity(snapshot, journalPacks);
    if (continuityError) {
      return blocked(continuityError);
    }

    const remote = emptyRemoteState();
    loadSnapshot(remote, snapshot);
    for (const pack of journalPacks) {
      const entries = [...(pack.payload.entries || [])].sort((left, right) => left.seq - right.seq);
      for (const entry of entries) applyJournalEntry(remote, entry);
    }
    for (const file of tombstoneFiles) {
      const pack = await downloadValidated(file, DRIVE_FORMATS.tombstones, EXPECTED_DATASET_ID);
      for (const tombstone of pack.tombstones || []) applyTombstone(remote, tombstone);
    }

    if (remote.unresolved.length) {
      lastReport = {
        expectedDatasetId: EXPECTED_DATASET_ID,
        status: "BLOCKED",
        explanations: [
          "Remote history produced unresolved apply conflicts, so a reliable remote logical state could not be established.",
        ],
        excludedMetadata: [...EXCLUDED_METADATA],
        counts: { ...emptyCounts(), Unresolved: remote.unresolved.length },
        items: remote.unresolved.map((row) => ({
          kind: row.kind,
          id: row.entityId,
          classification: "Unresolved",
          localRevision: row.localRevision ?? null,
          remoteRevision: row.remoteRevision ?? null,
        })),
        reconstructedFrom: {
          snapshot: true,
          journalPacks: journalPacks.length,
          tombstonePacks: tombstoneFiles.length,
        },
      };
      return lastReport;
    }

    const localStores = local.stores || {};
    const cursors = local.cursors || {};
    const items = [
      ...compareMaps("challenge", localStores.challenges, [...remote.challenges.values()], normaliseChallenge),
      ...compareMaps("module", localStores.modules, [...remote.modules.values()], normaliseModule),
      ...compareMaps("setting", localStores.settings, [...remote.settings.values()], normaliseSetting),
      ...compareMaps("chess-record", localStores.chessEntries, [...remote.chessEntries.values()], normaliseRecord),
      ...compareMaps(
        "general-learning-record",
        localStores.glEntries,
        [...remote.glEntries.values()],
        normaliseRecord,
      ),
      ...compareJournals(localStores, remote, cursors, snapshot),
      ...compareTombstones(
        localStores.tombstones || [],
        [...remote.tombstones.values()],
        (localStores.challenges || []).map((row) => row.challengeId),
        [...remote.challenges.keys()],
      ),
    ];

    for (const [storeName, remoteMap] of remote.unknown) {
      items.push(
        ...compareMaps(
          `unknown:${storeName}`,
          localStores[storeName] || [],
          [...remoteMap.values()],
          (row) => ({
            id: row.recordId || row.id,
            revision: row.revision ?? null,
          }),
        ),
      );
    }
    for (const storeName of Object.keys(localStores)) {
      if (
        [
          "challenges",
          "modules",
          "settings",
          "chessEntries",
          "glEntries",
          "tombstones",
          "changeJournal",
          "syncMeta",
          "syncOutbox",
          "syncConflicts",
          "appliedRemote",
        ].includes(storeName) ||
        remote.unknown.has(storeName)
      ) {
        continue;
      }
      items.push(
        ...compareMaps(
          `unknown:${storeName}`,
          localStores[storeName] || [],
          [],
          (row) => ({
            id: row.recordId || row.id,
            revision: row.revision ?? null,
          }),
        ),
      );
    }

    items.push({
      kind: "dataset-identity",
      id: EXPECTED_DATASET_ID,
      classification: cursors.datasetId === EXPECTED_DATASET_ID ? "Identical" : "Different",
      localRevision: null,
      remoteRevision: null,
    });
    items.push({
      kind: "cursor",
      id: "joinedDataset",
      classification: cursors.joinedDataset ? "Identical" : "Different",
      localRevision: null,
      remoteRevision: null,
    });
    items.push({
      kind: "cursor",
      id: "journalSeq",
      classification:
        Number(cursors.journalSeq || 0) ===
        Math.max(0, ...remote.journals.filter((row) => row.deviceId === cursors.deviceId).map((row) => row.seq || 0), snapshot.journalHeads?.[cursors.deviceId] || 0)
          ? "Identical"
          : "Different",
      localRevision: cursors.journalSeq ?? 0,
      remoteRevision: Math.max(
        0,
        ...remote.journals.filter((row) => row.deviceId === cursors.deviceId).map((row) => row.seq || 0),
        snapshot.journalHeads?.[cursors.deviceId] || 0,
      ),
    });

    const counts = countItems(items);
    const differences = items.filter((item) => item.classification !== "Identical");
    lastReport = {
      expectedDatasetId: EXPECTED_DATASET_ID,
      status: differences.length ? "DIFFERENCES FOUND" : "PASS",
      explanations: differences.length
        ? [
            "Local and reconstructed remote logical state are not identical. Differences are listed by id and revision.",
          ]
        : [
            "Local logical records match the remote state reconstructed from the initial snapshot plus later journal and tombstone packs.",
          ],
      excludedMetadata: [...EXCLUDED_METADATA],
      counts,
      items,
      reconstructedFrom: {
        snapshot: true,
        journalPacks: journalPacks.length,
        tombstonePacks: tombstoneFiles.length,
      },
    };
    return lastReport;
  } catch (error) {
    if (isAuthError(error)) {
      return blocked(error.message || "Google Drive authorisation expired during download.");
    }
    return blocked(error.message || "Remote history could not be reconstructed.");
  }
}
