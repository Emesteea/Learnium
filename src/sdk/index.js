/**
 * Learnium Module SDK foundation.
 *
 * This package gives modules the contract definitions and validation they
 * need. It does not discover, register, load, mount, or execute modules.
 */

export {
  PLATFORM_API_VERSION,
  MODULE_ENTRY_EXPORT,
  LIFECYCLE_METHODS,
  APPROVED_PLATFORM_SERVICES,
  REQUIRED_STORAGE_METHODS,
  CHALLENGE_STATUSES,
  REQUIRED_MANIFEST_FIELDS,
  SYSTEM_ID_PATTERN,
  MODULE_VERSION_PATTERN,
  MODULE_ENTRY_PATTERN,
  RESERVED_MODULE_FOLDER_NAMES,
  OFFICIAL_SYSTEM_IDS,
} from "./constants.js";

export {
  MODULE_ERROR_CODES,
  ModuleContractError,
  createContractError,
  isModuleContractError,
} from "./errors.js";

export {
  isValidSystemId,
  assertSystemId,
  assertFolderMatchesSystemId,
  systemIdsMatch,
} from "./identity.js";

export {
  isCompatiblePlatformApiVersion,
  assertCompatiblePlatformApiVersion,
  isCompatibleManifest,
  assertCompatibleManifest,
} from "./compatibility.js";

export {
  validateManifest,
  freezeManifest,
  assertManifest,
  defineManifest,
} from "./manifest.js";

export {
  LIFECYCLE_STATES,
  assertCreateModuleExport,
  validateModuleInstance,
  assertModuleInstance,
  assertMountArgs,
} from "./lifecycle.js";

export {
  validateChallengeContext,
  freezeChallengeContext,
  assertChallengeContext,
} from "./challenge-context.js";

export {
  listApprovedPlatformServices,
  validatePlatform,
  assertPlatform,
  assertApprovedPlatformService,
} from "./platform-services.js";

export { escapeHtml } from "./escape-html.js";
