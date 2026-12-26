import { PLATFORM_API_VERSION } from "../../sdk/constants.js";
import { assertPlatform } from "../../sdk/platform-services.js";
import { assertSystemId } from "../../sdk/identity.js";
import { createPersistentModuleStorage } from "../database/module-record-repository.js";
import {
  STORAGE_ERROR_CODES,
  createStorageError,
} from "../database/storage-errors.js";
import { isPreviewerTestChallengeId } from "./previewer-context.js";

const moduleStores = new Map();

function storeFor(systemId) {
  if (!moduleStores.has(systemId)) {
    moduleStores.set(systemId, new Map());
  }
  return moduleStores.get(systemId);
}

function cloneRecord(record) {
  return record ? structuredClone(record) : undefined;
}

function requireChallengeId(challengeId) {
  const id = String(challengeId ?? "").trim();
  if (!id) {
    throw new Error("challengeId is required.");
  }
  return id;
}

function defaultNotify(message) {
  const text = String(message ?? "").trim();
  if (!text || typeof document === "undefined") return;

  const region = document.querySelector("#toast-region");
  if (!region) return;

  const toast = document.createElement("div");
  toast.className = "toast";
  toast.setAttribute("role", "status");
  toast.textContent = text;
  region.append(toast);
  setTimeout(() => {
    toast.remove();
  }, 2400);
}

function defaultLog(level, message, detail) {
  const method = level === "error" ? "error" : level === "warn" ? "warn" : "info";
  console[method](`[learnium:${level || "info"}] ${message}`, detail ?? "");
}

function bindPlatform(systemId, storage, overrides) {
  const platform = {
    platformApiVersion: PLATFORM_API_VERSION,
    systemId,
    storage,
    notify: typeof overrides.notify === "function" ? overrides.notify : defaultNotify,
    log: typeof overrides.log === "function" ? overrides.log : defaultLog,
  };
  return assertPlatform(platform, systemId);
}

function requireMounted(mountedChallengeId, challengeId) {
  const requested = requireChallengeId(challengeId);
  if (mountedChallengeId && requested !== mountedChallengeId) {
    throw createStorageError(
      STORAGE_ERROR_CODES.FORBIDDEN,
      "This storage adapter can only access the mounted challenge.",
      { mountedChallengeId, challengeId: requested },
    );
  }
  return requested;
}

/**
 * In-memory adapter for the Module Previewer and Node tests.
 * Records never enter production IndexedDB stores.
 */
export function createInMemoryModulePlatform(systemId, overrides = {}) {
  const id = assertSystemId(systemId);
  const records = storeFor(id);
  const extraRecords = storeFor(`${id}::records`);
  const mountedChallengeId = overrides.challengeId
    ? requireChallengeId(overrides.challengeId)
    : null;

  const storage = {
    async get(challengeId) {
      return cloneRecord(records.get(requireMounted(mountedChallengeId, challengeId)));
    },
    async put(record) {
      const challengeId = requireMounted(mountedChallengeId, record?.challengeId);
      const stored = structuredClone({ ...record, challengeId });
      records.set(challengeId, stored);
      return cloneRecord(stored);
    },
    async delete(challengeId) {
      records.delete(requireMounted(mountedChallengeId, challengeId));
    },
    async list() {
      return [...records.values()].map((record) => cloneRecord(record));
    },
    async getRecord(recordId) {
      const stored = extraRecords.get(requireChallengeId(recordId));
      if (!stored) return undefined;
      if (mountedChallengeId && stored.challengeId !== mountedChallengeId) {
        throw createStorageError(
          STORAGE_ERROR_CODES.FORBIDDEN,
          "This storage adapter can only access the mounted challenge.",
        );
      }
      return cloneRecord(stored);
    },
    async putRecord(record) {
      const challengeId = requireMounted(
        mountedChallengeId,
        record?.challengeId ?? mountedChallengeId,
      );
      const recordId = record?.recordId
        ? requireChallengeId(record.recordId)
        : crypto.randomUUID();
      const existing = extraRecords.get(recordId);
      if (existing && record.revision !== existing.revision) {
        throw createStorageError(
          STORAGE_ERROR_CODES.CONFLICT,
          "This record changed in another tab. Reload and try again.",
        );
      }
      const stored = structuredClone({
        recordId,
        challengeId,
        systemId: id,
        kind: record.kind,
        data: record.data ?? {},
        revision: existing ? existing.revision + 1 : 1,
        createdAt: existing?.createdAt ?? new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      extraRecords.set(recordId, stored);
      return cloneRecord(stored);
    },
    async deleteRecord(recordId) {
      const stored = extraRecords.get(requireChallengeId(recordId));
      if (stored && mountedChallengeId && stored.challengeId !== mountedChallengeId) {
        throw createStorageError(
          STORAGE_ERROR_CODES.FORBIDDEN,
          "This storage adapter can only access the mounted challenge.",
        );
      }
      extraRecords.delete(requireChallengeId(recordId));
    },
    async listByChallenge(challengeId) {
      const idForList = requireMounted(mountedChallengeId, challengeId);
      return {
        records: [...extraRecords.values()]
          .filter((record) => record.challengeId === idForList)
          .map((record) => cloneRecord(record)),
        nextCursor: null,
      };
    },
  };

  return bindPlatform(id, storage, overrides);
}

/**
 * Production platform. Persistent IndexedDB storage is bound to one module
 * and the mounted challenge. Previewer challenge ids stay in-memory.
 */
export function createModulePlatform(systemId, overrides = {}) {
  const id = assertSystemId(systemId);
  const challengeId = overrides.challengeId
    ? requireChallengeId(overrides.challengeId)
    : null;

  if (overrides.memory === true || isPreviewerTestChallengeId(challengeId)) {
    return createInMemoryModulePlatform(id, overrides);
  }

  if (!challengeId) {
    throw createStorageError(
      STORAGE_ERROR_CODES.VALIDATION,
      "Production module storage requires the mounted challengeId.",
    );
  }

  return bindPlatform(
    id,
    createPersistentModuleStorage({ systemId: id, challengeId }),
    overrides,
  );
}

export function resetModulePlatformStores() {
  moduleStores.clear();
}
