export const LEARNIUM_DB_NAME = "learnium-local";
export const LEARNIUM_DB_VERSION = 4;

export const CHALLENGES_STORE = "challenges";
export const MODULES_STORE = "modules";
export const SETTINGS_STORE = "settings";
export const SYNC_META_STORE = "syncMeta";
export const CHANGE_JOURNAL_STORE = "changeJournal";
export const TOMBSTONES_STORE = "tombstones";
export const CHESS_ENTRIES_STORE = "chessEntries";
export const GL_ENTRIES_STORE = "glEntries";
export const SYNC_OUTBOX_STORE = "syncOutbox";
export const SYNC_CONFLICTS_STORE = "syncConflicts";
export const APPLIED_REMOTE_STORE = "appliedRemote";

export const CHALLENGE_KEY_PATH = "challengeId";

export const PLATFORM_STORES = Object.freeze([
  CHALLENGES_STORE,
  MODULES_STORE,
  SETTINGS_STORE,
  SYNC_META_STORE,
  CHANGE_JOURNAL_STORE,
  TOMBSTONES_STORE,
]);

export const MODULE_STORES = Object.freeze([
  CHESS_ENTRIES_STORE,
  GL_ENTRIES_STORE,
]);

export const VERSION_2_STORES = Object.freeze([
  ...PLATFORM_STORES,
  ...MODULE_STORES,
]);

export const VERSION_3_STORES = VERSION_2_STORES;

export const SYNC_STORES = Object.freeze([
  SYNC_OUTBOX_STORE,
  SYNC_CONFLICTS_STORE,
  APPLIED_REMOTE_STORE,
]);

export const CURRENT_STORES = Object.freeze([
  ...VERSION_3_STORES,
  ...SYNC_STORES,
]);

export const CHALLENGE_WRITE_STORES = Object.freeze([
  CHALLENGES_STORE,
  CHANGE_JOURNAL_STORE,
  TOMBSTONES_STORE,
  SYNC_META_STORE,
]);

export const MODULE_STORE_BY_SYSTEM_ID = Object.freeze({
  chess: CHESS_ENTRIES_STORE,
  "general-learning": GL_ENTRIES_STORE,
});

export const COMPATIBILITY_KIND_BY_SYSTEM_ID = Object.freeze({
  chess: "chess-notes",
  "general-learning": "general-learning-notes",
});

export const STORE_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9]*$/;

export function storeNameForSystemId(systemId) {
  return MODULE_STORE_BY_SYSTEM_ID[systemId] || null;
}

export function isPlatformStoreName(storeName) {
  return PLATFORM_STORES.includes(storeName);
}

export function compatibilityKindForSystemId(systemId) {
  return COMPATIBILITY_KIND_BY_SYSTEM_ID[systemId] || `${systemId}-notes`;
}

export function moduleWriteStores(storeName) {
  return Object.freeze([
    CHALLENGES_STORE,
    storeName,
    CHANGE_JOURNAL_STORE,
    TOMBSTONES_STORE,
    SYNC_META_STORE,
  ]);
}

export function cascadeDeleteStores(systemId) {
  const storeName = storeNameForSystemId(systemId);
  return storeName
    ? Object.freeze([...CHALLENGE_WRITE_STORES, storeName])
    : CHALLENGE_WRITE_STORES;
}

const OFFICIAL_MODULES = Object.freeze([
  Object.freeze({
    systemId: "chess",
    schemaVersion: 1,
    storeNames: Object.freeze(["chessEntries"]),
  }),
  Object.freeze({
    systemId: "general-learning",
    schemaVersion: 1,
    storeNames: Object.freeze(["glEntries"]),
  }),
]);

function ensureIndex(store, name, keyPath, options = {}) {
  if (!store.indexNames.contains(name)) {
    store.createIndex(name, keyPath, options);
  }
}

function ensureChallengesStore(db, transaction) {
  const store = db.objectStoreNames.contains(CHALLENGES_STORE)
    ? transaction.objectStore(CHALLENGES_STORE)
    : db.createObjectStore(CHALLENGES_STORE, { keyPath: CHALLENGE_KEY_PATH });

  ensureIndex(store, "byStatus", "status");
  ensureIndex(store, "bySystemId", "systemId");
  ensureIndex(store, "byUpdatedAt", "updatedAt");
  return store;
}

function ensureModulesStore(db) {
  if (db.objectStoreNames.contains(MODULES_STORE)) {
    return;
  }
  const store = db.createObjectStore(MODULES_STORE, { keyPath: "systemId" });
  store.createIndex("byAvailability", "availability");
}

function ensureSettingsStore(db) {
  if (!db.objectStoreNames.contains(SETTINGS_STORE)) {
    db.createObjectStore(SETTINGS_STORE, { keyPath: "key" });
  }
}

function ensureSyncMetaStore(db) {
  if (!db.objectStoreNames.contains(SYNC_META_STORE)) {
    db.createObjectStore(SYNC_META_STORE, { keyPath: "key" });
  }
}

function ensureJournalStore(db) {
  if (db.objectStoreNames.contains(CHANGE_JOURNAL_STORE)) {
    return;
  }
  const store = db.createObjectStore(CHANGE_JOURNAL_STORE, { keyPath: "journalId" });
  store.createIndex("bySeq", "seq", { unique: true });
  store.createIndex("byChallengeId", "challengeId");
  store.createIndex("byRecordedAt", "recordedAt");
  store.createIndex("byEntity", ["entityType", "entityId"]);
}

function ensureSyncOutboxStore(db) {
  if (db.objectStoreNames.contains(SYNC_OUTBOX_STORE)) {
    return;
  }
  const store = db.createObjectStore(SYNC_OUTBOX_STORE, { keyPath: "opId" });
  store.createIndex("byStatus", "status");
  store.createIndex("byCreatedAt", "createdAt");
}

function ensureSyncConflictsStore(db) {
  if (db.objectStoreNames.contains(SYNC_CONFLICTS_STORE)) {
    return;
  }
  const store = db.createObjectStore(SYNC_CONFLICTS_STORE, { keyPath: "conflictId" });
  store.createIndex("byStatus", "status");
  store.createIndex("byEntity", ["entityType", "entityId"]);
}

function ensureAppliedRemoteStore(db) {
  if (db.objectStoreNames.contains(APPLIED_REMOTE_STORE)) {
    return;
  }
  const store = db.createObjectStore(APPLIED_REMOTE_STORE, { keyPath: "appliedId" });
  store.createIndex("byRemote", ["deviceId", "journalId"], { unique: true });
}

function ensureTombstoneStore(db) {
  if (db.objectStoreNames.contains(TOMBSTONES_STORE)) {
    return;
  }
  const store = db.createObjectStore(TOMBSTONES_STORE, { keyPath: "tombstoneId" });
  store.createIndex("byEntity", ["entityType", "entityId"], { unique: true });
  store.createIndex("byChallengeId", "challengeId");
  store.createIndex("byDeletedAt", "deletedAt");
}

export function ensureModuleRecordStore(db, transaction, storeName) {
  const store = db.objectStoreNames.contains(storeName)
    ? transaction.objectStore(storeName)
    : db.createObjectStore(storeName, { keyPath: "recordId" });
  ensureIndex(store, "byChallengeId", "challengeId");
  ensureIndex(store, "byChallengeKind", ["challengeId", "kind"]);
  ensureIndex(store, "byChallengeUpdated", ["challengeId", "updatedAt"]);
  return store;
}

/**
 * Compatible declared-store upgrade. Creates missing module stores and indexes.
 * Never drops an existing store or record.
 */
export function ensureDeclaredModuleStores(db, transaction, declarations = []) {
  for (const declaration of declarations) {
    if (!declaration || typeof declaration.name !== "string") continue;
    ensureModuleRecordStore(db, transaction, declaration.name);
  }
}

function backfillChallengeRevisions(store) {
  const cursorRequest = store.openCursor();
  cursorRequest.onsuccess = () => {
    const cursor = cursorRequest.result;
    if (!cursor) return;
    const value = cursor.value && typeof cursor.value === "object" ? cursor.value : {};
    if (!Number.isInteger(value.revision) || value.revision < 1) {
      cursor.update({ ...value, revision: 1 });
    }
    cursor.continue();
  };
}

function putIfMissing(store, key, value) {
  const getRequest = store.get(key);
  getRequest.onsuccess = () => {
    if (getRequest.result === undefined) {
      store.put(value);
    }
  };
}

function bootstrapSyncMeta(transaction, timestamp) {
  const store = transaction.objectStore(SYNC_META_STORE);
  putIfMissing(store, "deviceId", {
    key: "deviceId",
    value: crypto.randomUUID(),
    updatedAt: timestamp,
  });
  putIfMissing(store, "databaseSchemaVersion", {
    key: "databaseSchemaVersion",
    value: LEARNIUM_DB_VERSION,
    updatedAt: timestamp,
  });
  putIfMissing(store, "journalSeq", {
    key: "journalSeq",
    value: 0,
    updatedAt: timestamp,
  });
  putIfMissing(store, "createdAt", {
    key: "createdAt",
    value: timestamp,
    updatedAt: timestamp,
  });
  putIfMissing(store, "uploadedJournalSeq", {
    key: "uploadedJournalSeq",
    value: 0,
    updatedAt: timestamp,
  });
  putIfMissing(store, "datasetId", {
    key: "datasetId",
    value: null,
    updatedAt: timestamp,
  });
  putIfMissing(store, "joinedDataset", {
    key: "joinedDataset",
    value: false,
    updatedAt: timestamp,
  });
  putIfMissing(store, "startPageToken", {
    key: "startPageToken",
    value: null,
    updatedAt: timestamp,
  });
  putIfMissing(store, "syncStatus", {
    key: "syncStatus",
    value: "idle",
    updatedAt: timestamp,
  });
  putIfMissing(store, "keepSeparate", {
    key: "keepSeparate",
    value: false,
    updatedAt: timestamp,
  });
}

function stampDatabaseSchemaVersion(transaction, timestamp) {
  transaction.objectStore(SYNC_META_STORE).put({
    key: "databaseSchemaVersion",
    value: LEARNIUM_DB_VERSION,
    updatedAt: timestamp,
  });
}

function bootstrapOfficialModules(transaction, timestamp) {
  const store = transaction.objectStore(MODULES_STORE);
  for (const official of OFFICIAL_MODULES) {
    putIfMissing(store, official.systemId, {
      systemId: official.systemId,
      schemaVersion: official.schemaVersion,
      storeNames: [...official.storeNames],
      availability: "available",
      updatedAt: timestamp,
    });
  }
}

/**
 * Compatible upgrades. Never drops a store or record.
 * Version 3 is the persistent-module compatibility boundary.
 * Version 4 adds sync stores only and never drops version 3 data.
 */
export function upgradeLearniumSchema(db, transaction, oldVersion, declaredStores = []) {
  const timestamp = new Date().toISOString();
  const challenges = ensureChallengesStore(db, transaction);

  if (oldVersion < 2) {
    backfillChallengeRevisions(challenges);
  }

  ensureModulesStore(db);
  ensureSettingsStore(db);
  ensureSyncMetaStore(db);
  ensureJournalStore(db);
  ensureTombstoneStore(db);
  ensureModuleRecordStore(db, transaction, CHESS_ENTRIES_STORE);
  ensureModuleRecordStore(db, transaction, GL_ENTRIES_STORE);
  ensureDeclaredModuleStores(db, transaction, declaredStores);
  ensureSyncOutboxStore(db);
  ensureSyncConflictsStore(db);
  ensureAppliedRemoteStore(db);

  bootstrapSyncMeta(transaction, timestamp);
  bootstrapOfficialModules(transaction, timestamp);

  if (oldVersion < LEARNIUM_DB_VERSION) {
    stampDatabaseSchemaVersion(transaction, timestamp);
  }
}
