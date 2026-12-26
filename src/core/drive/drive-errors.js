export const DRIVE_ERROR_CODES = Object.freeze({
  UNCONFIGURED: "DRIVE_UNCONFIGURED",
  AUTH: "DRIVE_AUTH",
  NETWORK: "DRIVE_NETWORK",
  API: "DRIVE_API",
  WRITE_FORBIDDEN: "DRIVE_WRITE_FORBIDDEN",
  QUOTA: "DRIVE_QUOTA",
  RATE_LIMIT: "DRIVE_RATE_LIMIT",
  PERMISSION: "DRIVE_PERMISSION",
  INTEGRITY: "DRIVE_INTEGRITY",
  SCHEMA: "DRIVE_SCHEMA",
});

export const RETRYABLE_DRIVE_CODES = Object.freeze([
  DRIVE_ERROR_CODES.NETWORK,
  DRIVE_ERROR_CODES.QUOTA,
  DRIVE_ERROR_CODES.RATE_LIMIT,
]);

export const PERMANENT_DRIVE_CODES = Object.freeze([
  DRIVE_ERROR_CODES.AUTH,
  DRIVE_ERROR_CODES.PERMISSION,
  DRIVE_ERROR_CODES.WRITE_FORBIDDEN,
  DRIVE_ERROR_CODES.INTEGRITY,
  DRIVE_ERROR_CODES.SCHEMA,
  DRIVE_ERROR_CODES.UNCONFIGURED,
]);

export class DriveError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.name = "DriveError";
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
  }
}

export function createDriveError(code, message, details) {
  return new DriveError(code, message, details);
}

export function isDriveError(error) {
  return error instanceof DriveError;
}

export function isRetryableDriveError(error) {
  return isDriveError(error) && RETRYABLE_DRIVE_CODES.includes(error.code);
}

export function isPermanentDriveError(error) {
  return isDriveError(error) && PERMANENT_DRIVE_CODES.includes(error.code);
}

export function classifyDriveHttpFailure(status, payload = null) {
  const reason = String(
    payload?.error?.errors?.[0]?.reason ||
      payload?.error?.status ||
      payload?.error ||
      "",
  ).toLowerCase();
  if (status === 401) {
    return DRIVE_ERROR_CODES.AUTH;
  }
  if (status === 429) {
    return DRIVE_ERROR_CODES.RATE_LIMIT;
  }
  if (status === 403) {
    if (
      reason.includes("quota") ||
      reason.includes("ratelimit") ||
      reason.includes("rateLimit") ||
      reason.includes("userratelimit")
    ) {
      return DRIVE_ERROR_CODES.QUOTA;
    }
    return DRIVE_ERROR_CODES.PERMISSION;
  }
  return DRIVE_ERROR_CODES.API;
}
