export const DRIVE_APPDATA_SCOPE =
  "https://www.googleapis.com/auth/drive.appdata";

export const GIS_SCRIPT_URL = "https://accounts.google.com/gsi/client";

export const DRIVE_FILES_ENDPOINT = "https://www.googleapis.com/drive/v3/files";

function readViteEnv() {
  try {
    return import.meta.env ?? {};
  } catch {
    return {};
  }
}

export function readGoogleClientId(env = readViteEnv()) {
  const value = env?.VITE_GOOGLE_CLIENT_ID;
  return typeof value === "string" ? value.trim() : "";
}

export function isDriveConfigured(env = readViteEnv()) {
  return readGoogleClientId(env).length > 0;
}
