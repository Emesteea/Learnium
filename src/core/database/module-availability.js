import { getModuleRegistry } from "../modules/module-registry.js";
import { runTransaction } from "./idb.js";
import {
  getLearniumDatabase,
  isStorageStale,
} from "./learnium-db.js";
import {
  MODULES_STORE,
  storeNameForSystemId,
} from "./schema.js";
import {
  STORAGE_ERROR_CODES,
  createStorageError,
} from "./storage-errors.js";
import { enqueueWrite } from "./write-queue.js";

function requireStorage() {
  if (isStorageStale()) {
    throw createStorageError(
      STORAGE_ERROR_CODES.STALE_CONNECTION,
      "Learnium storage changed in another tab. Reload this page to continue.",
    );
  }
  return getLearniumDatabase();
}

function storeNamesForModule(module) {
  const declared = Array.isArray(module?.manifest?.stores)
    ? module.manifest.stores.map((store) => store.name).filter(Boolean)
    : [];
  if (declared.length > 0) return declared;
  const official = storeNameForSystemId(module.systemId);
  return official ? [official] : [];
}

/**
 * Updates modules.availability from the current registry.
 * Missing modules are marked unavailable. Rows are never deleted.
 * Challenge systemId values are never rewritten.
 */
export async function syncModuleAvailability(registry = getModuleRegistry()) {
  return enqueueWrite(async () => {
    const db = requireStorage();
    const timestamp = new Date().toISOString();
    const discovered = registry.list();
    const discoveredIds = new Set(discovered.map((module) => module.systemId));

    return runTransaction(db, MODULES_STORE, "readwrite", (ctx, helpers) => {
      const store = ctx.store(MODULES_STORE);
      helpers.request(store.getAll(), (rows) => {
        const byId = new Map(rows.map((row) => [row.systemId, row]));
        const writes = [];

        for (const module of discovered) {
          const existing = byId.get(module.systemId);
          writes.push({
            systemId: module.systemId,
            schemaVersion:
              module.manifest?.schemaVersion ?? existing?.schemaVersion ?? 1,
            storeNames: storeNamesForModule(module),
            availability: "available",
            updatedAt: timestamp,
          });
        }

        for (const row of rows) {
          if (discoveredIds.has(row.systemId)) continue;
          writes.push({
            ...row,
            availability: "unavailable",
            updatedAt: timestamp,
          });
        }

        const writeNext = (index) => {
          if (index >= writes.length) {
            helpers.request(store.getAll(), (nextRows) => helpers.succeed(nextRows));
            return;
          }
          helpers.request(store.put(writes[index]), () => writeNext(index + 1));
        };

        writeNext(0);
      });
    });
  });
}
