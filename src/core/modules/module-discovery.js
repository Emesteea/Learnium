import {
  RESERVED_MODULE_FOLDER_NAMES,
} from "../../sdk/constants.js";
import { validateManifest } from "../../sdk/manifest.js";
import {
  collectDeclaredStores,
  validateDeclaredStores,
} from "../database/store-declarations.js";
import { isCompatibleManifest } from "../../sdk/compatibility.js";
import {
  assertFolderMatchesSystemId,
  isValidSystemId,
} from "../../sdk/identity.js";

const MANIFEST_PATH = /(?:^|\/)modules\/([^/]+)\/manifest\.js$/;
const ENTRY_PATH = /(?:^|\/)modules\/([^/]+)\/(.+\.js)$/;

function folderNameFromPath(modulePath, pattern) {
  const match = String(modulePath || "").match(pattern);
  return match ? match[1] : null;
}

function relativeEntryFromPath(modulePath) {
  const match = String(modulePath || "").match(ENTRY_PATH);
  return match ? `./${match[2]}` : null;
}

function readManifestExport(manifestModule) {
  if (!manifestModule || typeof manifestModule !== "object") {
    return null;
  }
  if (manifestModule.manifest) return manifestModule.manifest;
  if (manifestModule.default) return manifestModule.default;
  return null;
}

function reject(rejected, folderName, reason, details = undefined) {
  rejected.push({
    folderName,
    reason,
    ...(details !== undefined ? { details } : {}),
  });
}

/**
 * Build-time discovery result. Callers supply Vite glob maps; this function
 * does not scan the filesystem at runtime and cannot see modules added after
 * the last build.
 */
export function discoverModules({ manifests = {}, entries = {} } = {}) {
  const folders = new Map();
  const rejected = [];
  const accepted = [];
  const seenSystemIds = new Map();

  for (const manifestPath of Object.keys(manifests)) {
    const folderName = folderNameFromPath(manifestPath, MANIFEST_PATH);
    if (!folderName) continue;
    const current = folders.get(folderName) || { folderName };
    current.manifestPath = manifestPath;
    current.manifestModule = manifests[manifestPath];
    folders.set(folderName, current);
  }

  for (const entryPath of Object.keys(entries)) {
    const folderName = folderNameFromPath(entryPath, ENTRY_PATH);
    if (!folderName) continue;
    const current = folders.get(folderName) || { folderName };
    current.entryPaths = current.entryPaths || {};
    current.entryPaths[relativeEntryFromPath(entryPath)] = entryPath;
    current.entryLoaders = current.entryLoaders || {};
    current.entryLoaders[relativeEntryFromPath(entryPath)] = entries[entryPath];
    folders.set(folderName, current);
  }

  for (const folder of folders.values()) {
    const { folderName } = folder;

    if (RESERVED_MODULE_FOLDER_NAMES.includes(folderName)) {
      reject(rejected, folderName, "reserved-folder");
      continue;
    }

    if (!isValidSystemId(folderName)) {
      reject(rejected, folderName, "invalid-folder");
      continue;
    }

    if (!folder.manifestModule) {
      reject(rejected, folderName, "missing-manifest");
      continue;
    }

    const rawManifest = readManifestExport(folder.manifestModule);
    if (
      rawManifest &&
      typeof rawManifest === "object" &&
      rawManifest.platformApiVersion !== undefined &&
      !isCompatibleManifest(rawManifest)
    ) {
      reject(rejected, folderName, "incompatible", {
        platformApiVersion: rawManifest.platformApiVersion,
      });
      continue;
    }

    const manifestResult = validateManifest(rawManifest);
    if (!manifestResult.ok) {
      reject(rejected, folderName, "invalid-manifest", manifestResult.errors);
      continue;
    }

    const manifest = manifestResult.manifest;
    const declaredStores = validateDeclaredStores(
      manifest.stores,
      manifest.systemId,
    );
    if (!declaredStores.ok) {
      reject(rejected, folderName, "invalid-manifest", declaredStores.errors);
      continue;
    }

    try {
      assertFolderMatchesSystemId(folderName, manifest.systemId);
    } catch (error) {
      reject(rejected, folderName, "folder-mismatch", error.message);
      continue;
    }

    const loadEntry = folder.entryLoaders?.[manifest.entry];
    if (typeof loadEntry !== "function" && typeof loadEntry !== "object") {
      reject(rejected, folderName, "missing-entry", { entry: manifest.entry });
      continue;
    }

    if (seenSystemIds.has(manifest.systemId)) {
      reject(rejected, folderName, "duplicate", {
        systemId: manifest.systemId,
        existingFolder: seenSystemIds.get(manifest.systemId),
      });
      continue;
    }

    seenSystemIds.set(manifest.systemId, folderName);
    accepted.push(
      Object.freeze({
        systemId: manifest.systemId,
        folderName,
        manifest,
        loadEntry: async () => {
          const loaded =
            typeof loadEntry === "function" ? await loadEntry() : loadEntry;
          return loaded;
        },
      }),
    );
  }

  accepted.sort((left, right) => left.systemId.localeCompare(right.systemId));

  const declared = collectDeclaredStores(accepted);
  if (!declared.ok) {
    const colliding = new Set();
    for (const module of accepted) {
      const names = (module.manifest.stores || []).map((store) => store.name);
      if (names.some((name) => declared.errors.some((error) => error.includes(name)))) {
        colliding.add(module.systemId);
      }
    }
    const kept = [];
    for (const module of accepted) {
      if (colliding.has(module.systemId)) {
        reject(rejected, module.folderName, "invalid-manifest", declared.errors);
      } else {
        kept.push(module);
      }
    }
    return {
      modules: kept,
      rejected,
    };
  }

  return {
    modules: accepted,
    rejected,
  };
}
