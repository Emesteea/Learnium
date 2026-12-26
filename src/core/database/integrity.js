import { getModuleRegistry } from "../modules/module-registry.js";
import { isRecognisedSystemId } from "../modules/module-catalogue.js";
import { runTransaction } from "./idb.js";
import {
  getLearniumDatabase,
  getStorageStatus,
  isStorageStale,
} from "./learnium-db.js";
import {
  CHANGE_JOURNAL_STORE,
  CHALLENGES_STORE,
  CURRENT_STORES,
  LEARNIUM_DB_VERSION,
  MODULE_STORES,
  MODULES_STORE,
  SYNC_META_STORE,
  TOMBSTONES_STORE,
} from "./schema.js";
import {
  STORAGE_ERROR_CODES,
  createStorageError,
} from "./storage-errors.js";

let lastReport = null;

function requireStorage() {
  if (isStorageStale()) {
    throw createStorageError(
      STORAGE_ERROR_CODES.STALE_CONNECTION,
      "Learnium storage changed in another tab. Reload this page to continue.",
    );
  }
  return getLearniumDatabase();
}

function issue({ store, recordId = null, challengeId = null, systemId = null, reason }) {
  return { store, recordId, challengeId, systemId, reason };
}

function failedReport(error) {
  return {
    status: "failed",
    ok: false,
    scannedAt: new Date().toISOString(),
    issues: [],
    error:
      error instanceof Error && error.message
        ? error.message
        : "Learnium could not complete the integrity scan.",
  };
}

function cleanOrIssues(issues) {
  return {
    status: issues.length === 0 ? "clean" : "issues",
    ok: true,
    scannedAt: new Date().toISOString(),
    issues,
    error: null,
  };
}

function readAllStores(db, storeNames) {
  return runTransaction(db, storeNames, "readonly", (ctx, helpers) => {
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
}

export function getLastIntegrityReport() {
  return lastReport;
}

/**
 * Read-only integrity scan. Reports problems and never deletes, rewrites,
 * or repairs records. Scan failure is distinct from a clean result.
 */
export async function scanIntegrity() {
  try {
    const status = getStorageStatus();
    if (!status.available) {
      lastReport = failedReport(
        status.error || new Error("Learnium storage is not open."),
      );
      return lastReport;
    }

    const db = requireStorage();
    const missingStores = CURRENT_STORES.filter(
      (storeName) => !db.objectStoreNames.contains(storeName),
    );
    if (missingStores.length > 0) {
      lastReport = cleanOrIssues(
        missingStores.map((storeName) =>
          issue({
            store: storeName,
            reason: "Required store is missing.",
          }),
        ),
      );
      return lastReport;
    }

    if (db.version !== LEARNIUM_DB_VERSION) {
      lastReport = cleanOrIssues([
        issue({
          store: SYNC_META_STORE,
          reason: `Database version ${db.version} does not match schema ${LEARNIUM_DB_VERSION}.`,
        }),
      ]);
      return lastReport;
    }

    const snapshot = await readAllStores(db, [
      CHALLENGES_STORE,
      MODULES_STORE,
      SYNC_META_STORE,
      CHANGE_JOURNAL_STORE,
      TOMBSTONES_STORE,
      ...MODULE_STORES,
    ]);

    const issues = [];
    const challenges = new Map(
      snapshot[CHALLENGES_STORE].map((row) => [row.challengeId, row]),
    );
    const tombstones = snapshot[TOMBSTONES_STORE];
    const registry = getModuleRegistry();

    const schemaRow = snapshot[SYNC_META_STORE].find(
      (row) => row.key === "databaseSchemaVersion",
    );
    if (!schemaRow || schemaRow.value !== LEARNIUM_DB_VERSION) {
      issues.push(
        issue({
          store: SYNC_META_STORE,
          reason: "databaseSchemaVersion is missing or does not match the open database.",
        }),
      );
    }

    const deviceRow = snapshot[SYNC_META_STORE].find((row) => row.key === "deviceId");
    if (!deviceRow || typeof deviceRow.value !== "string" || !deviceRow.value.trim()) {
      issues.push(
        issue({
          store: SYNC_META_STORE,
          reason: "deviceId is missing.",
        }),
      );
    }

    for (const challenge of snapshot[CHALLENGES_STORE]) {
      if (!registry.has(challenge.systemId)) {
        issues.push(
          issue({
            store: CHALLENGES_STORE,
            challengeId: challenge.challengeId,
            systemId: challenge.systemId,
            reason: isRecognisedSystemId(challenge.systemId)
              ? "Challenge is assigned to an unavailable module."
              : "Challenge is assigned to an unknown module.",
          }),
        );
      }

      const challengeTombstone = tombstones.find(
        (row) => row.entityType === "challenge" && row.entityId === challenge.challengeId,
      );
      if (challengeTombstone) {
        issues.push(
          issue({
            store: CHALLENGES_STORE,
            challengeId: challenge.challengeId,
            systemId: challenge.systemId,
            reason: "A live challenge row exists for a tombstoned challenge id.",
          }),
        );
      }
    }

    for (const storeName of MODULE_STORES) {
      for (const record of snapshot[storeName]) {
        const challenge = challenges.get(record.challengeId);
        if (!challenge) {
          issues.push(
            issue({
              store: storeName,
              recordId: record.recordId,
              challengeId: record.challengeId,
              systemId: record.systemId,
              reason: "Module record is orphaned because its challenge is missing.",
            }),
          );
        } else if (challenge.systemId !== record.systemId) {
          issues.push(
            issue({
              store: storeName,
              recordId: record.recordId,
              challengeId: record.challengeId,
              systemId: record.systemId,
              reason: "Module record systemId does not match its challenge.",
            }),
          );
        }

        if (!registry.has(record.systemId)) {
          issues.push(
            issue({
              store: storeName,
              recordId: record.recordId,
              challengeId: record.challengeId,
              systemId: record.systemId,
              reason: isRecognisedSystemId(record.systemId)
                ? "Module record belongs to an unavailable module."
                : "Module record belongs to an unknown module.",
            }),
          );
        }

        const recordTombstone = tombstones.find(
          (row) =>
            row.entityType === "module-record" && row.entityId === record.recordId,
        );
        if (recordTombstone) {
          issues.push(
            issue({
              store: storeName,
              recordId: record.recordId,
              challengeId: record.challengeId,
              systemId: record.systemId,
              reason: "A live module record exists for a tombstoned record id.",
            }),
          );
        }
      }
    }

    lastReport = cleanOrIssues(issues);
    return lastReport;
  } catch (error) {
    lastReport = failedReport(error);
    return lastReport;
  }
}
