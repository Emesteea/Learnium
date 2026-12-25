export const MODULE_ERROR_CODES = Object.freeze({
  INVALID_ID: "MODULE_INVALID_ID",
  INVALID_MANIFEST: "MODULE_INVALID_MANIFEST",
  INCOMPATIBLE_API: "MODULE_INCOMPATIBLE_API",
  INVALID_LIFECYCLE: "MODULE_INVALID_LIFECYCLE",
  INVALID_CHALLENGE: "MODULE_INVALID_CHALLENGE",
  INVALID_PLATFORM: "MODULE_INVALID_PLATFORM",
  FORBIDDEN_ACCESS: "MODULE_FORBIDDEN_ACCESS",
  VALIDATION: "MODULE_VALIDATION",
});

export class ModuleContractError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.name = "ModuleContractError";
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
  }
}

export function createContractError(code, message, details) {
  return new ModuleContractError(code, message, details);
}

export function isModuleContractError(error) {
  return error instanceof ModuleContractError;
}
