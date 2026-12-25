import { PERMANENT_SYSTEM_IDS } from "./system-ids.js";
import { isRecognisedSystemId, lookupModule } from "./module-catalogue.js";

let activeRegistry = null;

function freezeRejected(rejected) {
  return Object.freeze(
    (rejected || []).map((entry) => Object.freeze({ ...entry })),
  );
}

export function createModuleRegistry({ modules = [], rejected = [] } = {}) {
  const bySystemId = new Map();

  for (const module of modules) {
    if (!module?.systemId || bySystemId.has(module.systemId)) {
      continue;
    }
    bySystemId.set(module.systemId, module);
  }

  const rejectedEntries = freezeRejected(rejected);

  return {
    list() {
      return [...bySystemId.values()];
    },

    get(systemId) {
      return bySystemId.get(systemId) || null;
    },

    has(systemId) {
      return bySystemId.has(systemId);
    },

    rejected() {
      return rejectedEntries;
    },

    resolve(systemId) {
      const registered = bySystemId.get(systemId);
      if (registered) {
        return {
          status: "available",
          systemId,
          module: registered,
          recognised: isRecognisedSystemId(systemId) || PERMANENT_SYSTEM_IDS.includes(systemId),
        };
      }

      const catalogue = lookupModule(systemId);
      return {
        status: "unavailable",
        systemId,
        module: null,
        recognised: catalogue.recognised,
        rejected: rejectedEntries.filter(
          (entry) => entry.folderName === systemId || entry.details?.systemId === systemId,
        ),
      };
    },
  };
}

export function setModuleRegistry(registry) {
  activeRegistry = registry;
  return activeRegistry;
}

export function getModuleRegistry() {
  if (!activeRegistry) {
    activeRegistry = createModuleRegistry();
  }
  return activeRegistry;
}

export function isModuleAvailable(systemId) {
  return getModuleRegistry().has(systemId);
}
