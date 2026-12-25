import {
  SYSTEM_ID_CHESS,
  SYSTEM_ID_GENERAL_LEARNING,
} from "./system-ids.js";

/**
 * Phase 2 static catalogue. Later discovery may feed this list without
 * changing stored systemId values. Lookup never derives an id from a name.
 */
export const UNAVAILABLE_MODULE_LABEL = "Unavailable";

const CATALOGUE = Object.freeze([
  Object.freeze({
    systemId: SYSTEM_ID_CHESS,
    name: "Chess",
  }),
  Object.freeze({
    systemId: SYSTEM_ID_GENERAL_LEARNING,
    name: "General Learning",
  }),
]);

const CATALOGUE_BY_SYSTEM_ID = new Map(
  CATALOGUE.map((entry) => [entry.systemId, entry]),
);

function cloneCatalogueEntry(entry) {
  return {
    systemId: entry.systemId,
    name: entry.name,
  };
}

export function listModuleCatalogue() {
  return CATALOGUE.map(cloneCatalogueEntry);
}

export function isRecognisedSystemId(systemId) {
  return typeof systemId === "string" && CATALOGUE_BY_SYSTEM_ID.has(systemId);
}

export function lookupModule(systemId) {
  if (isRecognisedSystemId(systemId)) {
    const entry = CATALOGUE_BY_SYSTEM_ID.get(systemId);
    return {
      systemId: entry.systemId,
      name: entry.name,
      recognised: true,
      unavailable: false,
    };
  }

  return {
    systemId,
    name: UNAVAILABLE_MODULE_LABEL,
    recognised: false,
    unavailable: true,
  };
}
