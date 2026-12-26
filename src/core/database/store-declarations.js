import {
  MODULE_STORE_BY_SYSTEM_ID,
  PLATFORM_STORES,
  STORE_NAME_PATTERN,
  SYNC_STORES,
} from "./schema.js";

const REQUIRED_INDEX = "byChallengeId";

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function validateDeclaredStores(stores, systemId) {
  const errors = [];

  if (stores === undefined) {
    return { ok: true, errors: [], stores: undefined };
  }

  if (!Array.isArray(stores)) {
    return {
      ok: false,
      errors: ["Manifest stores must be an array when present."],
      stores: null,
    };
  }

  const seen = new Set();
  const normalised = [];

  for (const [index, store] of stores.entries()) {
    if (!isPlainObject(store)) {
      errors.push(`Manifest stores[${index}] must be an object.`);
      continue;
    }

    const name = typeof store.name === "string" ? store.name.trim() : "";
    if (!name || !STORE_NAME_PATTERN.test(name)) {
      errors.push(`Manifest stores[${index}].name must be a non-empty identifier.`);
    } else if (PLATFORM_STORES.includes(name) || SYNC_STORES.includes(name)) {
      errors.push(`Manifest store ${name} collides with a platform store.`);
    } else if (seen.has(name)) {
      errors.push(`Manifest store ${name} is declared more than once.`);
    } else {
      seen.add(name);
    }

    if (store.keyPath !== "recordId") {
      errors.push(`Manifest store ${name || index} keyPath must be recordId.`);
    }

    const indexes = Array.isArray(store.indexes) ? store.indexes : [];
    const hasChallengeIndex = indexes.some(
      (entry) =>
        isPlainObject(entry) &&
        entry.name === REQUIRED_INDEX &&
        entry.keyPath === "challengeId",
    );
    if (!hasChallengeIndex) {
      errors.push(
        `Manifest store ${name || index} must declare index byChallengeId on challengeId.`,
      );
    }

    if (store.systemId !== undefined && store.systemId !== systemId) {
      errors.push(`Manifest store ${name || index} owner must equal ${systemId}.`);
    }

    const official = MODULE_STORE_BY_SYSTEM_ID[systemId];
    if (official && name && name !== official) {
      errors.push(
        `Official module ${systemId} may only declare store ${official}.`,
      );
    }

    normalised.push(
      Object.freeze({
        name,
        keyPath: "recordId",
        indexes: Object.freeze(
          indexes.map((entry) =>
            Object.freeze({
              name: entry.name,
              keyPath: entry.keyPath,
              unique: entry.unique === true,
            }),
          ),
        ),
        systemId,
      }),
    );
  }

  if (errors.length > 0) {
    return { ok: false, errors, stores: null };
  }

  return {
    ok: true,
    errors: [],
    stores: Object.freeze(normalised),
  };
}

export function collectDeclaredStores(modules = []) {
  const byName = new Map();
  const errors = [];

  for (const module of modules) {
    const stores = module?.manifest?.stores;
    if (!stores) continue;
    for (const store of stores) {
      if (byName.has(store.name) && byName.get(store.name) !== module.systemId) {
        errors.push(
          `Store ${store.name} is declared by both ${byName.get(store.name)} and ${module.systemId}.`,
        );
        continue;
      }
      byName.set(store.name, module.systemId);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    stores: [...byName.keys()].map((name) => ({
      name,
      systemId: byName.get(name),
    })),
  };
}
