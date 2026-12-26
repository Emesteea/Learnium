export const DRIVE_ERROR_CODES = Object.freeze({
  UNCONFIGURED: "DRIVE_UNCONFIGURED",
  AUTH: "DRIVE_AUTH",
  NETWORK: "DRIVE_NETWORK",
  API: "DRIVE_API",
  WRITE_FORBIDDEN: "DRIVE_WRITE_FORBIDDEN",
});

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
