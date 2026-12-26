import {
  DRIVE_FILES_ENDPOINT,
} from "./drive-config.js";
import {
  DRIVE_ERROR_CODES,
  classifyDriveHttpFailure,
  createDriveError,
} from "./drive-errors.js";
import { getAccessToken, markGoogleAuthExpired } from "./google-auth.js";

const LIST_FIELDS =
  "nextPageToken,files(id,name,mimeType,appProperties,modifiedTime,md5Checksum,sha256Checksum,size,parents)";
const METADATA_FIELDS =
  "id,name,mimeType,appProperties,modifiedTime,md5Checksum,sha256Checksum,size,parents";

const DRIVE_UPLOAD_ENDPOINT = "https://www.googleapis.com/upload/drive/v3/files";
const DRIVE_GENERATE_IDS_ENDPOINT = "https://www.googleapis.com/drive/v3/files/generateIds";
const DRIVE_CHANGES_ENDPOINT = "https://www.googleapis.com/drive/v3/changes";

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

async function driveRequest(url, options = {}) {
  const token = requireToken();
  let response;
  try {
    response = await runtime.fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.headers || {}),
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

  return response;
}

async function readJson(response) {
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

async function readErrorPayload(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function throwDriveHttpError(response, fallbackMessage) {
  const payload = await readErrorPayload(response);
  const code = classifyDriveHttpFailure(response.status, payload);
  if (code === DRIVE_ERROR_CODES.AUTH) {
    markGoogleAuthExpired();
  }
  throw createDriveError(code, fallbackMessage || `Google Drive returned ${response.status}.`, {
    status: response.status,
    reason: payload?.error?.errors?.[0]?.reason || payload?.error || null,
  });
}

async function driveGet(url) {
  const response = await driveRequest(url, { method: "GET" });
  if (!response.ok) {
    await throwDriveHttpError(response);
  }
  return readJson(response);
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
      contentSha256: file.appProperties?.contentSha256 || null,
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
    throw createDriveError(DRIVE_ERROR_CODES.API, "A Drive file id is required.");
  }
  const params = new URLSearchParams({ fields: METADATA_FIELDS });
  return driveGet(`${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(id)}?${params}`);
}

export async function downloadFileText(fileId) {
  const id = String(fileId || "").trim();
  if (!id) {
    throw createDriveError(DRIVE_ERROR_CODES.API, "A Drive file id is required.");
  }
  const response = await driveRequest(
    `${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(id)}?alt=media`,
    { method: "GET" },
  );
  if (!response.ok) {
    await throwDriveHttpError(response);
  }
  return response.text();
}

export async function downloadFileBytes(fileId) {
  const id = String(fileId || "").trim();
  if (!id) {
    throw createDriveError(DRIVE_ERROR_CODES.API, "A Drive file id is required.");
  }
  const response = await driveRequest(
    `${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(id)}?alt=media`,
    { method: "GET" },
  );
  if (!response.ok) {
    await throwDriveHttpError(response);
  }
  if (typeof response.arrayBuffer === "function") {
    return new Uint8Array(await response.arrayBuffer());
  }
  const text = await response.text();
  return new TextEncoder().encode(text);
}

export async function generateAppDataIds(count = 1) {
  const params = new URLSearchParams({
    count: String(count),
    space: "appDataFolder",
  });
  const payload = await driveGet(`${DRIVE_GENERATE_IDS_ENDPOINT}?${params}`);
  return payload.ids || [];
}

export async function inspectLearniumAppData() {
  const files = await listAppDataFiles();
  const learniumFiles = files.filter(isLearniumFile);
  return {
    fileCount: files.length,
    learniumFileCount: learniumFiles.length,
    files,
    learniumFiles,
    dataset: recogniseDatasetIdentity(files),
  };
}

function learniumProperties({
  kind,
  datasetId,
  deviceId,
  schemaVersion,
  contentSha256,
  writerDeviceId,
}) {
  return {
    learniumApp: "learnium",
    learniumKind: kind,
    datasetId: datasetId || "",
    deviceId: deviceId || "",
    schemaVersion: String(schemaVersion ?? 4),
    contentSha256: contentSha256 || "",
    writerDeviceId: writerDeviceId || deviceId || "",
  };
}

export async function createAppDataFile({
  fileId,
  name,
  content,
  kind,
  datasetId,
  deviceId,
  schemaVersion = 4,
  contentSha256,
  writerDeviceId,
  resumableUri = null,
  onSession = null,
}) {
  const metadata = {
    id: fileId,
    name,
    parents: ["appDataFolder"],
    mimeType: "application/json",
    appProperties: learniumProperties({
      kind,
      datasetId,
      deviceId,
      schemaVersion,
      contentSha256,
      writerDeviceId,
    }),
  };

  let sessionUri = resumableUri;
  if (!sessionUri) {
    const start = await driveRequest(
      `${DRIVE_UPLOAD_ENDPOINT}?uploadType=resumable&fields=${encodeURIComponent(METADATA_FIELDS)}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=UTF-8",
        },
        body: JSON.stringify(metadata),
      },
    );

    if (start.status === 409) {
      const existing = await getFileMetadata(fileId);
      return { created: false, conflict: true, metadata: existing, resumableUri: null };
    }
    if (start.status === 403 || start.status === 429 || start.status === 401) {
      await throwDriveHttpError(start);
    }
    if (!start.ok) {
      throw createDriveError(
        DRIVE_ERROR_CODES.API,
        `Google Drive returned ${start.status}.`,
        { status: start.status },
      );
    }
    sessionUri = start.headers?.get?.("Location") || start.headers?.get?.("location");
    if (!sessionUri) {
      throw createDriveError(
        DRIVE_ERROR_CODES.API,
        "Google Drive did not return a resumable upload URI.",
      );
    }
    if (typeof onSession === "function") {
      await onSession(sessionUri);
    }
  }

  const bytes = new TextEncoder().encode(content);
  const upload = await driveRequest(sessionUri, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json; charset=UTF-8",
      "Content-Range": `bytes 0-${Math.max(bytes.length - 1, 0)}/${bytes.length}`,
    },
    body: content,
  });

  if (upload.status === 308) {
    return { created: false, incomplete: true, resumableUri: sessionUri };
  }
  if (upload.status === 404 || (upload.status >= 400 && upload.status < 500 && upload.status !== 409)) {
    return { created: false, restart: true, resumableUri: null, status: upload.status };
  }
  if (upload.status === 409) {
    const existing = await getFileMetadata(fileId);
    return { created: false, conflict: true, metadata: existing, resumableUri: null };
  }
  if (upload.status === 403 || upload.status === 429 || upload.status === 401) {
    await throwDriveHttpError(upload);
  }
  if (!upload.ok) {
    throw createDriveError(
      DRIVE_ERROR_CODES.API,
      `Google Drive returned ${upload.status}.`,
      { status: upload.status, resumableUri: sessionUri },
    );
  }

  const metadataResult = await readJson(upload);
  return { created: true, metadata: metadataResult, resumableUri: null };
}

export async function updateOwnDeviceFile({
  fileId,
  content,
  deviceId,
  datasetId,
  contentSha256,
}) {
  const metadata = await getFileMetadata(fileId);
  if (metadata?.appProperties?.deviceId !== deviceId) {
    throw createDriveError(
      DRIVE_ERROR_CODES.WRITE_FORBIDDEN,
      "Learnium can update only this device’s own Drive file.",
    );
  }

  const response = await driveRequest(
    `${DRIVE_UPLOAD_ENDPOINT}/${encodeURIComponent(fileId)}?uploadType=media&fields=${encodeURIComponent(METADATA_FIELDS)}`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: content,
    },
  );
  if (!response.ok) {
    throw createDriveError(
      DRIVE_ERROR_CODES.API,
      `Google Drive returned ${response.status}.`,
      { status: response.status },
    );
  }

  await driveRequest(`${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(fileId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify({
      appProperties: learniumProperties({
        kind: "device",
        datasetId,
        deviceId,
        schemaVersion: 4,
        contentSha256,
        writerDeviceId: deviceId,
      }),
    }),
  });

  return readJson(response);
}

export async function getStartPageToken() {
  const params = new URLSearchParams({ spaces: "appDataFolder" });
  const payload = await driveGet(
    `${DRIVE_CHANGES_ENDPOINT}/startPageToken?${params}`,
  );
  return payload.startPageToken || null;
}

export async function listDriveChanges(pageToken) {
  const changes = [];
  let token = pageToken;
  let newStartPageToken = null;

  do {
    const params = new URLSearchParams({
      spaces: "appDataFolder",
      pageToken: token,
      fields: "nextPageToken,newStartPageToken,changes(fileId,removed,file(id,name,appProperties,sha256Checksum))",
    });
    const payload = await driveGet(`${DRIVE_CHANGES_ENDPOINT}?${params}`);
    changes.push(...(payload.changes || []));
    token = payload.nextPageToken || "";
    if (payload.newStartPageToken) newStartPageToken = payload.newStartPageToken;
  } while (token);

  return { changes, newStartPageToken };
}

export async function deleteSupersededSnapshot(fileId, { confirmedReplacementId } = {}) {
  const id = String(fileId || "").trim();
  if (!id) {
    throw createDriveError(DRIVE_ERROR_CODES.API, "A Drive file id is required.");
  }
  if (!confirmedReplacementId) {
    throw createDriveError(
      DRIVE_ERROR_CODES.WRITE_FORBIDDEN,
      "Learnium cannot delete a snapshot before a newer snapshot is verified.",
    );
  }
  const metadata = await getFileMetadata(id);
  if (metadata?.appProperties?.learniumKind !== "snapshot") {
    throw createDriveError(
      DRIVE_ERROR_CODES.WRITE_FORBIDDEN,
      "Learnium can delete only a superseded recovery snapshot.",
    );
  }
  const response = await driveRequest(
    `${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
  if (!response.ok && response.status !== 404) {
    await throwDriveHttpError(response);
  }
  return { deleted: true, fileId: id };
}

export function rejectDriveWrite(action = "write") {
  throw createDriveError(
    DRIVE_ERROR_CODES.WRITE_FORBIDDEN,
    `Learnium Drive cannot ${action}.`,
  );
}
