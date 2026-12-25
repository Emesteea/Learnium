import { SYSTEM_ID_PATTERN } from "./constants.js";
import {
  MODULE_ERROR_CODES,
  createContractError,
} from "./errors.js";

/**
 * Permanent module ids are lowercase kebab-case. Display names must never
 * be slugified, lower-cased, or otherwise turned into a systemId.
 */
export function isValidSystemId(value) {
  return typeof value === "string" && SYSTEM_ID_PATTERN.test(value);
}

export function assertSystemId(value, label = "systemId") {
  if (!isValidSystemId(value)) {
    throw createContractError(
      MODULE_ERROR_CODES.INVALID_ID,
      `${label} must be a permanent lowercase kebab-case id and must not be derived from a display name.`,
      { value },
    );
  }
  return value;
}

export function assertFolderMatchesSystemId(folderName, systemId) {
  const id = assertSystemId(systemId);
  if (folderName !== id) {
    throw createContractError(
      MODULE_ERROR_CODES.INVALID_ID,
      `Module folder name must equal the permanent systemId (${id}).`,
      { folderName, systemId: id },
    );
  }
  return id;
}

export function systemIdsMatch(left, right) {
  return isValidSystemId(left) && left === right;
}
