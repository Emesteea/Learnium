import {
  APPROVED_PLATFORM_SERVICES,
  PLATFORM_API_VERSION,
  REQUIRED_STORAGE_METHODS,
} from "./constants.js";
import { assertCompatiblePlatformApiVersion } from "./compatibility.js";
import {
  MODULE_ERROR_CODES,
  createContractError,
} from "./errors.js";
import { assertSystemId } from "./identity.js";

function fail(message, details) {
  throw createContractError(
    MODULE_ERROR_CODES.INVALID_PLATFORM,
    message,
    details,
  );
}

function hasMethods(target, methods) {
  return (
    target &&
    typeof target === "object" &&
    methods.every((method) => typeof target[method] === "function")
  );
}

export function listApprovedPlatformServices() {
  return [...APPROVED_PLATFORM_SERVICES];
}

export function validatePlatform(platform, moduleSystemId) {
  const errors = [];

  if (!platform || typeof platform !== "object") {
    return {
      ok: false,
      errors: ["createModule(platform) requires a platform-services object."],
    };
  }

  try {
    assertCompatiblePlatformApiVersion(
      platform.platformApiVersion,
      PLATFORM_API_VERSION,
    );
  } catch (error) {
    errors.push(error.message);
  }

  try {
    assertSystemId(platform.systemId, "platform.systemId");
  } catch (error) {
    errors.push(error.message);
  }

  if (
    moduleSystemId !== undefined &&
    platform.systemId !== moduleSystemId
  ) {
    errors.push("platform.systemId must match the module manifest systemId.");
  }

  if (!hasMethods(platform.storage, REQUIRED_STORAGE_METHODS)) {
    errors.push(
      "platform.storage must provide get, put, delete, and list scoped to this module.",
    );
  }

  if (typeof platform.notify !== "function") {
    errors.push("platform.notify must be a function.");
  }

  if (typeof platform.log !== "function") {
    errors.push("platform.log must be a function.");
  }

  if (platform.indexedDB !== undefined || platform.database !== undefined) {
    errors.push("Modules must not receive the raw database or IndexedDB.");
  }

  return {
    ok: errors.length === 0,
    errors,
  };
}

export function assertPlatform(platform, moduleSystemId) {
  const result = validatePlatform(platform, moduleSystemId);
  if (!result.ok) {
    fail(result.errors.join(" "), { errors: result.errors });
  }
  return platform;
}

export function assertApprovedPlatformService(serviceName) {
  if (!APPROVED_PLATFORM_SERVICES.includes(serviceName)) {
    throw createContractError(
      MODULE_ERROR_CODES.FORBIDDEN_ACCESS,
      `${serviceName} is not an approved module platform service.`,
      { serviceName },
    );
  }
  return serviceName;
}
