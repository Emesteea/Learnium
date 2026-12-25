import { PLATFORM_API_VERSION } from "../../sdk/constants.js";
import { isCompatibleManifest } from "../../sdk/compatibility.js";
import { lookupModule } from "./module-catalogue.js";
import { getModuleRegistry } from "./module-registry.js";
import { PERMANENT_SYSTEM_IDS } from "./system-ids.js";

const REJECTED_REASON_LABELS = Object.freeze({
  "reserved-folder": "Reserved module folder",
  "invalid-folder": "Invalid module folder",
  "missing-manifest": "Missing manifest",
  incompatible: "Incompatible platformApiVersion",
  "invalid-manifest": "Invalid manifest",
  "folder-mismatch": "Folder name does not match systemId",
  "missing-entry": "Missing module entry",
  duplicate: "Duplicate systemId",
});

function rejectedSystemId(entry) {
  if (typeof entry?.details?.systemId === "string" && entry.details.systemId) {
    return entry.details.systemId;
  }
  return entry?.folderName || "";
}

function rejectedCompatible(entry) {
  if (entry?.reason === "incompatible") return false;
  if (
    entry?.details &&
    typeof entry.details === "object" &&
    !Array.isArray(entry.details) &&
    entry.details.platformApiVersion !== undefined
  ) {
    return isCompatibleManifest(entry.details);
  }
  return null;
}

function freezeItem(item) {
  return Object.freeze({
    ...item,
    manifest: item.manifest ? Object.freeze({ ...item.manifest }) : null,
    details: item.details === undefined ? null : item.details,
  });
}

/**
 * Lists discovered, rejected, and missing permanent modules for the
 * developer Module Previewer. Uses the production registry only.
 */
export function listPreviewerModules(registry = getModuleRegistry()) {
  const items = [];
  const registeredIds = new Set();

  for (const module of registry.list()) {
    registeredIds.add(module.systemId);
    const lookup = lookupModule(module.systemId);
    items.push(
      freezeItem({
        key: `registered:${module.systemId}`,
        systemId: module.systemId,
        folderName: module.folderName,
        name: module.manifest.name,
        description: module.manifest.description,
        recognised: lookup.recognised,
        available: true,
        compatible: isCompatibleManifest(module.manifest),
        rejected: false,
        missing: false,
        reason: null,
        reasonLabel: null,
        details: null,
        manifest: module.manifest,
        platformApiVersion: module.manifest.platformApiVersion,
        corePlatformApiVersion: PLATFORM_API_VERSION,
      }),
    );
  }

  for (const rejected of registry.rejected()) {
    const systemId = rejectedSystemId(rejected);
    const lookup = lookupModule(systemId);
    items.push(
      freezeItem({
        key: `rejected:${rejected.folderName}:${rejected.reason}`,
        systemId,
        folderName: rejected.folderName,
        name: lookup.recognised ? lookup.name : rejected.folderName,
        description: REJECTED_REASON_LABELS[rejected.reason] || rejected.reason,
        recognised: lookup.recognised,
        available: false,
        compatible: rejectedCompatible(rejected),
        rejected: true,
        missing: false,
        reason: rejected.reason,
        reasonLabel: REJECTED_REASON_LABELS[rejected.reason] || rejected.reason,
        details: rejected.details ?? null,
        manifest: null,
        platformApiVersion:
          rejected.details &&
          typeof rejected.details === "object" &&
          !Array.isArray(rejected.details)
            ? rejected.details.platformApiVersion ?? null
            : null,
        corePlatformApiVersion: PLATFORM_API_VERSION,
      }),
    );
  }

  for (const systemId of PERMANENT_SYSTEM_IDS) {
    if (registeredIds.has(systemId)) continue;
    if (items.some((item) => item.systemId === systemId && item.rejected)) {
      continue;
    }

    const lookup = lookupModule(systemId);
    items.push(
      freezeItem({
        key: `missing:${systemId}`,
        systemId,
        folderName: systemId,
        name: lookup.name,
        description: "This permanent module id is not installed.",
        recognised: true,
        available: false,
        compatible: null,
        rejected: false,
        missing: true,
        reason: "unavailable",
        reasonLabel: "Unavailable",
        details: null,
        manifest: null,
        platformApiVersion: null,
        corePlatformApiVersion: PLATFORM_API_VERSION,
      }),
    );
  }

  return items;
}

export function findPreviewerModule(systemId, registry = getModuleRegistry()) {
  return (
    listPreviewerModules(registry).find(
      (item) => item.available && item.systemId === systemId,
    ) ||
    listPreviewerModules(registry).find((item) => item.systemId === systemId) ||
    null
  );
}
