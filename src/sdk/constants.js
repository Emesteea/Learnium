/**
 * Module-facing Learnium contract constants.
 * Core runtime, discovery, and storage stay outside this SDK.
 */

export const PLATFORM_API_VERSION = "1.0";

export const MODULE_ENTRY_EXPORT = "createModule";

export const LIFECYCLE_METHODS = Object.freeze(["mount", "unmount"]);

export const APPROVED_PLATFORM_SERVICES = Object.freeze([
  "storage",
  "notify",
  "log",
]);

export const REQUIRED_STORAGE_METHODS = Object.freeze([
  "get",
  "put",
  "delete",
  "list",
]);

export const CHALLENGE_STATUSES = Object.freeze(["active", "completed"]);

export const REQUIRED_MANIFEST_FIELDS = Object.freeze([
  "systemId",
  "name",
  "description",
  "version",
  "schemaVersion",
  "platformApiVersion",
  "entry",
]);

export const SYSTEM_ID_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

export const MODULE_VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

export const MODULE_ENTRY_PATTERN = /^\.\/[A-Za-z0-9._/-]+\.js$/;

export const RESERVED_MODULE_FOLDER_NAMES = Object.freeze([
  "template",
  "templates",
  "_template",
  "official-module",
]);

export const OFFICIAL_SYSTEM_IDS = Object.freeze(["chess", "general-learning"]);
