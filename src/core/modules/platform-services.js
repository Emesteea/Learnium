import { PLATFORM_API_VERSION } from "../../sdk/constants.js";
import { assertPlatform } from "../../sdk/platform-services.js";
import { assertSystemId } from "../../sdk/identity.js";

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

/**
 * Authorised platform services for one module. Storage is in-memory for this
 * batch because module object stores are not part of the current schema.
 * Records stay keyed by challengeId and isolated by systemId.
 */
export function createModulePlatform(systemId, overrides = {}) {
  const id = assertSystemId(systemId);
  const records = storeFor(id);

  const platform = {
    platformApiVersion: PLATFORM_API_VERSION,
    systemId: id,
    storage: {
      async get(challengeId) {
        return cloneRecord(records.get(requireChallengeId(challengeId)));
      },
      async put(record) {
        const challengeId = requireChallengeId(record?.challengeId);
        const stored = structuredClone({ ...record, challengeId });
        records.set(challengeId, stored);
        return cloneRecord(stored);
      },
      async delete(challengeId) {
        records.delete(requireChallengeId(challengeId));
      },
      async list() {
        return [...records.values()].map((record) => cloneRecord(record));
      },
    },
    notify: typeof overrides.notify === "function" ? overrides.notify : defaultNotify,
    log: typeof overrides.log === "function" ? overrides.log : defaultLog,
  };

  return assertPlatform(platform, id);
}

export function resetModulePlatformStores() {
  moduleStores.clear();
}
