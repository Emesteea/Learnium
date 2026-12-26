import { DRIVE_FILES_ENDPOINT } from "./drive-config.js";
import { DRIVE_ERROR_CODES, createDriveError } from "./drive-errors.js";
import { getAccessToken, markGoogleAuthExpired } from "./google-auth.js";

const LIST_FIELDS =
  "nextPageToken,files(id,name,mimeType,appProperties,modifiedTime,md5Checksum,sha256Checksum,size,parents)";
const METADATA_FIELDS =
  "id,name,mimeType,appProperties,modifiedTime,md5Checksum,sha256Checksum,size,parents";

const defaultRuntime = {
  fetch: (...args) => globalThis.fetch(...args),
  getAccessToken,
};

let runtime = { ...defaultRuntime };

export function setDriveAdapterRuntimeForTests(overrides = {}) {
  runtime = { ...defaultRuntime, ...overrides };
}

export function resetDriveAdapterForTests() {
  runtime = { ...defaultRuntime };
}

function requireToken() {
  const token = runtime.getAccessToken();
  if (!token) {
    throw createDriveError(
      DRIVE_ERROR_CODES.AUTH,
      "Google Drive is not connected.",
    );
  }
  return token;
}

async function driveGet(url) {
  const token = requireToken();
  let response;
  try {
    response = await runtime.fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  } catch (cause) {
    throw createDriveError(
      DRIVE_ERROR_CODES.NETWORK,
      "Learnium could not reach Google Drive.",
      { cause },
    );
  }

  if (response.status === 401) {
    markGoogleAuthExpired();
    throw createDriveError(
      DRIVE_ERROR_CODES.AUTH,
      "Google Drive authorisation expired. Reconnect to continue.",
    );
  }

  if (!response.ok) {
    throw createDriveError(
      DRIVE_ERROR_CODES.API,
      `Google Drive returned ${response.status}.`,
      { status: response.status },
    );
  }

  try {
    return await response.json();
  } catch (cause) {
    throw createDriveError(
      DRIVE_ERROR_CODES.API,
      "Google Drive returned an unreadable response.",
      { cause },
    );
  }
}

export function isLearniumFile(file) {
  return file?.appProperties?.learniumApp === "learnium";
}

export function isDatasetIdentityFile(file) {
  if (!isLearniumFile(file)) return false;
  const kind = file.appProperties?.learniumKind;
  const name = String(file.name || "");
  return kind === "dataset" || /^dataset\/[^/]+\.json$/.test(name);
}

export function recogniseDatasetIdentity(files) {
  const datasets = (files || [])
    .filter(isDatasetIdentityFile)
    .map((file) => ({
      fileId: file.id,
      name: file.name || "",
      datasetId: file.appProperties?.datasetId || null,
      schemaVersion: file.appProperties?.schemaVersion || null,
    }));

  return {
    detected: datasets.length > 0,
    count: datasets.length,
    datasets,
  };
}

export async function listAppDataFiles() {
  const files = [];
  let pageToken = "";

  do {
    const params = new URLSearchParams({
      spaces: "appDataFolder",
      pageSize: "1000",
      fields: LIST_FIELDS,
      q: "trashed=false",
    });
    if (pageToken) params.set("pageToken", pageToken);

    const payload = await driveGet(`${DRIVE_FILES_ENDPOINT}?${params}`);
    files.push(...(payload.files || []));
    pageToken = payload.nextPageToken || "";
  } while (pageToken);

  return files;
}

export async function getFileMetadata(fileId) {
  const id = String(fileId || "").trim();
  if (!id) {
    throw createDriveError(
      DRIVE_ERROR_CODES.API,
      "A Drive file id is required.",
    );
  }

  const params = new URLSearchParams({ fields: METADATA_FIELDS });
  return driveGet(`${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(id)}?${params}`);
}

export async function inspectLearniumAppData() {
  const files = await listAppDataFiles();
  const learniumFiles = files.filter(isLearniumFile);
  return {
    fileCount: files.length,
    learniumFileCount: learniumFiles.length,
    dataset: recogniseDatasetIdentity(files),
  };
}

export function rejectDriveWrite(action = "write") {
  throw createDriveError(
    DRIVE_ERROR_CODES.WRITE_FORBIDDEN,
    `Learnium Drive Batch 1 cannot ${action}. Dataset files are not created or changed.`,
  );
}
