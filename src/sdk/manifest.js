import {
  MODULE_ENTRY_PATTERN,
  MODULE_VERSION_PATTERN,
  PLATFORM_API_VERSION,
  REQUIRED_MANIFEST_FIELDS,
} from "./constants.js";
import { assertCompatiblePlatformApiVersion } from "./compatibility.js";
import {
  MODULE_ERROR_CODES,
  createContractError,
} from "./errors.js";
import { assertSystemId } from "./identity.js";

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim() !== "";
}

function fail(message, details) {
  throw createContractError(
    MODULE_ERROR_CODES.INVALID_MANIFEST,
    message,
    details,
  );
}

export function validateManifest(manifest) {
  const errors = [];

  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return {
      ok: false,
      errors: ["Manifest must be an object."],
      manifest: null,
    };
  }

  for (const field of REQUIRED_MANIFEST_FIELDS) {
    if (manifest[field] === undefined || manifest[field] === null) {
      errors.push(`Manifest field ${field} is required.`);
    }
  }

  if (manifest.systemId !== undefined) {
    try {
      assertSystemId(manifest.systemId);
    } catch (error) {
      errors.push(error.message);
    }
  }

  if (manifest.name !== undefined && !isNonEmptyString(manifest.name)) {
    errors.push("Manifest name must be a non-empty string.");
  }

  if (
    manifest.description !== undefined &&
    !isNonEmptyString(manifest.description)
  ) {
    errors.push("Manifest description must be a non-empty string.");
  }

  if (
    manifest.version !== undefined &&
    (typeof manifest.version !== "string" ||
      !MODULE_VERSION_PATTERN.test(manifest.version))
  ) {
    errors.push("Manifest version must be a module release in x.y.z form.");
  }

  if (
    manifest.schemaVersion !== undefined &&
    (!Number.isInteger(manifest.schemaVersion) || manifest.schemaVersion < 1)
  ) {
    errors.push("Manifest schemaVersion must be an integer of 1 or greater.");
  }

  if (manifest.platformApiVersion !== undefined) {
    try {
      assertCompatiblePlatformApiVersion(manifest.platformApiVersion);
    } catch (error) {
      errors.push(error.message);
    }
  }

  if (
    manifest.entry !== undefined &&
    (typeof manifest.entry !== "string" ||
      !MODULE_ENTRY_PATTERN.test(manifest.entry) ||
      manifest.entry.includes(".."))
  ) {
    errors.push(
      "Manifest entry must be a relative .js path inside the module folder.",
    );
  }

  if (errors.length > 0) {
    return { ok: false, errors, manifest: null };
  }

  return {
    ok: true,
    errors: [],
    manifest: freezeManifest(manifest),
  };
}

export function freezeManifest(manifest) {
  return Object.freeze({
    systemId: manifest.systemId,
    name: manifest.name.trim(),
    description: manifest.description.trim(),
    version: manifest.version,
    schemaVersion: manifest.schemaVersion,
    platformApiVersion: manifest.platformApiVersion,
    entry: manifest.entry,
  });
}

export function assertManifest(manifest) {
  const result = validateManifest(manifest);
  if (!result.ok) {
    fail(result.errors.join(" "), { errors: result.errors });
  }
  return result.manifest;
}

export function defineManifest(fields) {
  return assertManifest({
    platformApiVersion: PLATFORM_API_VERSION,
    entry: "./index.js",
    ...fields,
  });
}
