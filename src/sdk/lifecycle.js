import { LIFECYCLE_METHODS, MODULE_ENTRY_EXPORT } from "./constants.js";
import {
  MODULE_ERROR_CODES,
  createContractError,
} from "./errors.js";

export const LIFECYCLE_STATES = Object.freeze({
  CREATED: "created",
  MOUNTED: "mounted",
  UNMOUNTED: "unmounted",
});

function fail(message, details) {
  throw createContractError(
    MODULE_ERROR_CODES.INVALID_LIFECYCLE,
    message,
    details,
  );
}

export function assertCreateModuleExport(entryModule) {
  if (!entryModule || typeof entryModule[MODULE_ENTRY_EXPORT] !== "function") {
    fail(`Module entry must export ${MODULE_ENTRY_EXPORT}(platform).`);
  }
  return entryModule[MODULE_ENTRY_EXPORT];
}

export function validateModuleInstance(instance) {
  const errors = [];

  if (!instance || typeof instance !== "object") {
    return {
      ok: false,
      errors: ["createModule(platform) must return a module instance."],
    };
  }

  for (const method of LIFECYCLE_METHODS) {
    if (typeof instance[method] !== "function") {
      errors.push(`Module instance must provide ${method}().`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
  };
}

export function assertModuleInstance(instance) {
  const result = validateModuleInstance(instance);
  if (!result.ok) {
    fail(result.errors.join(" "), { errors: result.errors });
  }
  return instance;
}

export function assertMountArgs({ root, challenge } = {}) {
  if (!root || typeof root !== "object") {
    fail("mount requires a module root element.");
  }
  if (!challenge || typeof challenge !== "object") {
    fail("mount requires a challenge context.");
  }
  return { root, challenge };
}
