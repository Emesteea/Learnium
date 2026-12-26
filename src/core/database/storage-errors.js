export const STORAGE_ERROR_CODES = Object.freeze({
  UNAVAILABLE: "STORAGE_UNAVAILABLE",
  STALE_CONNECTION: "STORAGE_STALE_CONNECTION",
  NOT_FOUND: "STORAGE_NOT_FOUND",
  VALIDATION: "STORAGE_VALIDATION",
  FORBIDDEN: "STORAGE_FORBIDDEN",
  CONFLICT: "STORAGE_CONFLICT",
  TRANSACTION: "STORAGE_TRANSACTION",
  QUOTA: "STORAGE_QUOTA",
});

export class StorageError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.name = "StorageError";
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
  }
}

export function createStorageError(code, message, details) {
  return new StorageError(code, message, details);
}

export function isStorageError(error) {
  return error instanceof StorageError;
}

export function storageErrorFromCause(cause, fallbackMessage) {
  if (cause instanceof StorageError) return cause;

  const name = cause && typeof cause.name === "string" ? cause.name : "";
  if (name === "QuotaExceededError") {
    return createStorageError(
      STORAGE_ERROR_CODES.QUOTA,
      "Learnium local storage is full.",
      { cause },
    );
  }

  const detail =
    cause && typeof cause.message === "string" && cause.message.trim()
      ? cause.message.trim()
      : fallbackMessage;
  return createStorageError(STORAGE_ERROR_CODES.TRANSACTION, detail, { cause });
}
