import {
  downloadFileBytes,
  getFileMetadata,
  listAppDataFiles,
} from "../drive/drive-adapter.js";
import { DRIVE_ERROR_CODES, isDriveError } from "../drive/drive-errors.js";
import { getAccessToken, getGoogleAuthStatus } from "../drive/google-auth.js";
import { sha256Hex } from "./content-hash.js";
import { readSyncCursors } from "./sync-cursors.js";
import { DRIVE_FORMATS, parseAndValidateRemoteFile } from "./validate-remote.js";

export const EXPECTED_DATASET_ID = "2616f6fe-c93b-438c-ac18-24b55c531949";
export const DIAGNOSTIC_STATUSES = Object.freeze(["PASS", "FAIL", "BLOCKED", "NOT TESTED"]);
export const DIAGNOSTIC_CATEGORIES = Object.freeze([
  "Authentication",
  "Dataset discovery",
  "File integrity",
  "Schema validation",
  "Overall result",
]);

const SCHEMA_VERSION = 4;

let lastReport = null;

function category(name, status, explanations = []) {
  return { name, status, explanations: explanations.filter(Boolean) };
}

function isAuthError(error) {
  return isDriveError(error) && error.code === DRIVE_ERROR_CODES.AUTH;
}

function findListedFile(files, predicate) {
  return (files || []).filter(predicate);
}

function listedByName(files, name) {
  return findListedFile(files, (file) => file?.name === name);
}

function listedById(files, fileId) {
  return findListedFile(files, (file) => file?.id === fileId);
}

async function readJoinState() {
  try {
    const cursors = await readSyncCursors();
    return {
      available: true,
      datasetId: cursors.datasetId || null,
      joinedDataset: Boolean(cursors.joinedDataset),
      keepSeparate: Boolean(cursors.keepSeparate),
      syncStatus: cursors.syncStatus || null,
      deviceIdPresent: Boolean(cursors.deviceId),
    };
  } catch (error) {
    return {
      available: false,
      error: error?.message || "Local join state could not be read.",
    };
  }
}

function localRemoteSection(joinState, remoteDatasetFound) {
  const explanations = [
    "Learning-content comparison is NOT TESTED. No existing read-only content comparison reports whether local rows match the remote snapshot.",
    "A matching dataset ID alone is not treated as a dataset match.",
  ];

  if (!joinState.available) {
    explanations.unshift(
      `Local join state could not be read: ${joinState.error}`,
    );
  } else {
    explanations.unshift(
      `Local join state: joinedDataset=${joinState.joinedDataset}; keepSeparate=${joinState.keepSeparate}; local datasetId=${joinState.datasetId || "none"}; syncStatus=${joinState.syncStatus || "unknown"}.`,
    );
    if (joinState.datasetId && joinState.datasetId === EXPECTED_DATASET_ID && remoteDatasetFound) {
      explanations.push(
        "Local and remote dataset IDs are the same. That only shows the datasets appear related by identity, not that their learning content matches.",
      );
    } else if (remoteDatasetFound) {
      explanations.push(
        "The local database does not currently share the expected remote dataset ID, so the datasets appear independent by identity.",
      );
    }
  }

  return {
    status: "NOT TESTED",
    explanations,
    joinState,
  };
}

async function downloadAndInspect(file, expectedFormat, datasetId) {
  const metadata = await getFileMetadata(file.id);
  const bytes = await downloadFileBytes(file.id);
  const actualSha256 = await sha256Hex(bytes);
  const declaredSha256 = metadata?.appProperties?.contentSha256 || file.appProperties?.contentSha256 || "";
  const hashMatches = Boolean(declaredSha256) && declaredSha256 === actualSha256;
  const validated = await parseAndValidateRemoteFile({
    bytes,
    expectedFormat,
    datasetId,
    schemaVersion: SCHEMA_VERSION,
  });

  return {
    name: file.name || metadata?.name || "",
    fileId: file.id,
    kind: metadata?.appProperties?.learniumKind || file.appProperties?.learniumKind || "",
    declaredSha256,
    actualSha256,
    hashMatches,
    missingDeclaredHash: !declaredSha256,
    validated,
    payload: validated.payload || null,
    schemaVersion: validated.payload?.schemaVersion ?? metadata?.appProperties?.schemaVersion ?? null,
    datasetId: validated.payload?.datasetId || metadata?.appProperties?.datasetId || null,
    format: validated.payload?.format || null,
  };
}

function integrityExplanations(inspected) {
  const explanations = [];
  if (inspected.missingDeclaredHash) {
    explanations.push(`${inspected.name} has no appProperties.contentSha256 to compare.`);
  } else if (!inspected.hashMatches) {
    explanations.push(
      `${inspected.name} SHA-256 ${inspected.actualSha256} does not match appProperties.contentSha256 ${inspected.declaredSha256}.`,
    );
  }
  return explanations;
}

function schemaExplanations(inspected, expectedFormat, expectedDatasetId) {
  const explanations = [];
  if (!inspected.validated.ok) {
    explanations.push(`${inspected.name}: ${inspected.validated.error}`);
  }
  if (inspected.payload) {
    if (inspected.payload.format !== expectedFormat) {
      explanations.push(
        `${inspected.name} format is ${inspected.payload.format || "missing"}; expected ${expectedFormat}.`,
      );
    }
    if (inspected.payload.datasetId !== expectedDatasetId) {
      explanations.push(
        `${inspected.name} datasetId is ${inspected.payload.datasetId || "missing"}; expected ${expectedDatasetId}.`,
      );
    }
    if (Number(inspected.payload.schemaVersion) !== SCHEMA_VERSION) {
      explanations.push(
        `${inspected.name} schemaVersion is ${inspected.payload.schemaVersion ?? "missing"}; expected ${SCHEMA_VERSION}.`,
      );
    }
  }
  return explanations;
}

function blockedReport(reason, joinState) {
  const remaining = "Not tested because Google Drive authentication is blocked.";
  return {
    expectedDatasetId: EXPECTED_DATASET_ID,
    categories: [
      category("Authentication", "BLOCKED", [reason]),
      category("Dataset discovery", "NOT TESTED", [remaining]),
      category("File integrity", "NOT TESTED", [remaining]),
      category("Schema validation", "NOT TESTED", [remaining]),
      category("Overall result", "BLOCKED", [reason]),
    ],
    files: [],
    localRemote: localRemoteSection(joinState, false),
    overall: "BLOCKED",
  };
}

export function getLastDriveDiagnosticReport() {
  return lastReport;
}

export function resetDriveDiagnosticForTests() {
  lastReport = null;
}

export function formatDriveDiagnosticReport(report) {
  if (!report) return "No diagnostic report yet.";
  const lines = [
    `Expected dataset ID: ${report.expectedDatasetId}`,
    `Overall result: ${report.overall}`,
    "",
  ];

  for (const item of report.categories) {
    lines.push(`${item.name}: ${item.status}`);
    for (const explanation of item.explanations) {
      lines.push(`- ${explanation}`);
    }
    lines.push("");
  }

  if (report.files.length) {
    lines.push("Files:");
    for (const file of report.files) {
      lines.push(
        `- ${file.name}: hash ${file.hashMatches ? "matched" : "did not match"}; format ${file.format || "unknown"}; schema ${file.schemaVersion ?? "unknown"}`,
      );
    }
    lines.push("");
  }

  lines.push(`Local versus remote: ${report.localRemote.status}`);
  for (const explanation of report.localRemote.explanations) {
    lines.push(`- ${explanation}`);
  }

  return lines.join("\n");
}

export async function runDriveDatasetDiagnostic() {
  const joinState = await readJoinState();
  const auth = getGoogleAuthStatus();
  const token = getAccessToken();

  if (!token) {
    const reason = auth.expired
      ? "Google Drive authorisation expired. Reconnect in this browser, then run the diagnostic again."
      : "Google Drive is not connected in this browser session. Connect here first. The diagnostic reuses the in-memory token and cannot use another session’s token.";
    lastReport = blockedReport(reason, joinState);
    return lastReport;
  }

  const authentication = category("Authentication", "PASS", [
    "This browser session has an in-memory Drive token. The token is not stored or shown.",
  ]);

  let files;
  try {
    files = await listAppDataFiles();
  } catch (error) {
    if (isAuthError(error)) {
      lastReport = blockedReport(
        error.message || "Google Drive authorisation expired during listing.",
        joinState,
      );
      return lastReport;
    }
    lastReport = {
      expectedDatasetId: EXPECTED_DATASET_ID,
      categories: [
        authentication,
        category("Dataset discovery", "FAIL", [
          error.message || "appDataFolder could not be listed.",
        ]),
        category("File integrity", "NOT TESTED", [
          "Files were not downloaded because listing failed.",
        ]),
        category("Schema validation", "NOT TESTED", [
          "Payloads were not validated because listing failed.",
        ]),
        category("Overall result", "FAIL", [
          "The remote dataset could not be listed.",
        ]),
      ],
      files: [],
      localRemote: localRemoteSection(joinState, false),
      overall: "FAIL",
    };
    return lastReport;
  }

  const identityName = `dataset/${EXPECTED_DATASET_ID}.json`;
  const identityMatches = listedByName(files, identityName);
  const discoveryNotes = [
    `Listed ${files.length} appDataFolder file${files.length === 1 ? "" : "s"}.`,
  ];
  const discoveryFailures = [];

  if (identityMatches.length === 0) {
    discoveryFailures.push(`Identity file ${identityName} was not found.`);
  } else if (identityMatches.length > 1) {
    discoveryFailures.push(
      `More than one file is named ${identityName}. File IDs were not assumed.`,
    );
  } else {
    discoveryNotes.push(`Found identity file ${identityName}.`);
  }

  const identityFile = identityMatches.length === 1 ? identityMatches[0] : null;
  const inspected = [];
  const integrityFailures = [];
  const schemaFailures = [];
  let identityPayload = null;
  let snapshotFile = null;
  let deviceFile = null;
  let tombstoneFile = null;
  let stoppedForAuth = false;
  let authStopReason = "";

  async function inspectRequired(file, expectedFormat, label) {
    try {
      const result = await downloadAndInspect(file, expectedFormat, EXPECTED_DATASET_ID);
      inspected.push(result);
      integrityFailures.push(...integrityExplanations(result));
      schemaFailures.push(...schemaExplanations(result, expectedFormat, EXPECTED_DATASET_ID));
      return result;
    } catch (error) {
      if (isAuthError(error)) {
        stoppedForAuth = true;
        authStopReason =
          error.message || "Google Drive authorisation expired during download.";
        return null;
      }
      integrityFailures.push(
        `${label} could not be downloaded: ${error.message || "Drive download failed."}`,
      );
      return null;
    }
  }

  if (identityFile) {
    const identityResult = await inspectRequired(
      identityFile,
      DRIVE_FORMATS.dataset,
      identityName,
    );
    identityPayload = identityResult?.payload || null;
  }

  if (!stoppedForAuth && identityPayload) {
    if (!identityPayload.createdByDeviceId) {
      schemaFailures.push("Identity file is missing createdByDeviceId.");
    }
    if (!identityPayload.initialSnapshotId) {
      schemaFailures.push("Identity file is missing initialSnapshotId.");
    }
    if (!identityPayload.initialSnapshotSha256) {
      schemaFailures.push("Identity file is missing initialSnapshotSha256.");
    }

    const snapshotId = identityPayload.initialSnapshotId;
    if (snapshotId) {
      const byId = listedById(files, snapshotId);
      const byName = listedByName(files, snapshotId);
      const snapshotMatches = byId.length ? byId : byName;
      if (snapshotMatches.length === 0) {
        discoveryFailures.push(
          `Snapshot named by initialSnapshotId ${snapshotId} was not found in the listing.`,
        );
      } else if (snapshotMatches.length > 1) {
        discoveryFailures.push(
          `More than one listed file matches initialSnapshotId ${snapshotId}.`,
        );
      } else {
        snapshotFile = snapshotMatches[0];
        discoveryNotes.push(`Found snapshot ${snapshotFile.name || snapshotFile.id}.`);
      }
    }

    const deviceId = identityPayload.createdByDeviceId;
    if (deviceId) {
      const deviceName = `devices/${deviceId}.json`;
      const deviceMatches = listedByName(files, deviceName);
      if (deviceMatches.length === 0) {
        discoveryFailures.push(`Creating-device file ${deviceName} was not found.`);
      } else if (deviceMatches.length > 1) {
        discoveryFailures.push(`More than one file is named ${deviceName}.`);
      } else {
        deviceFile = deviceMatches[0];
        discoveryNotes.push(`Found creating-device file ${deviceName}.`);
      }

      const tombstoneName = `tombstones/${deviceId}-initial.json`;
      const tombstoneMatches = listedByName(files, tombstoneName);
      if (tombstoneMatches.length === 0) {
        discoveryFailures.push(`Tombstone pack ${tombstoneName} was not found.`);
      } else if (tombstoneMatches.length > 1) {
        discoveryFailures.push(`More than one file is named ${tombstoneName}.`);
      } else {
        tombstoneFile = tombstoneMatches[0];
        discoveryNotes.push(`Found tombstone pack ${tombstoneName}.`);
      }
    }
  } else if (!stoppedForAuth && identityFile && !identityPayload) {
    discoveryFailures.push(
      "Related snapshot, device, and tombstone files were not resolved because the identity payload was not valid.",
    );
  }

  let snapshotResult = null;
  if (!stoppedForAuth && snapshotFile) {
    snapshotResult = await inspectRequired(
      snapshotFile,
      DRIVE_FORMATS.snapshot,
      snapshotFile.name || "snapshot",
    );
  }
  if (!stoppedForAuth && deviceFile) {
    await inspectRequired(deviceFile, DRIVE_FORMATS.device, deviceFile.name);
  }
  if (!stoppedForAuth && tombstoneFile) {
    await inspectRequired(
      tombstoneFile,
      DRIVE_FORMATS.tombstones,
      tombstoneFile.name,
    );
  }

  if (stoppedForAuth) {
    lastReport = blockedReport(authStopReason, joinState);
    lastReport.files = inspected.map((file) => ({
      name: file.name,
      hashMatches: file.hashMatches,
      format: file.format,
      schemaVersion: file.schemaVersion,
    }));
    return lastReport;
  }

  if (
    identityPayload &&
    snapshotResult?.actualSha256 &&
    identityPayload.initialSnapshotSha256 &&
    snapshotResult.actualSha256 !== identityPayload.initialSnapshotSha256
  ) {
    integrityFailures.push(
      `Snapshot SHA-256 ${snapshotResult.actualSha256} does not match identity initialSnapshotSha256 ${identityPayload.initialSnapshotSha256}.`,
    );
  }

  if (identityPayload && snapshotResult?.payload) {
    if (snapshotResult.payload.createdByDeviceId !== identityPayload.createdByDeviceId) {
      schemaFailures.push(
        "Snapshot createdByDeviceId does not match the identity creating device.",
      );
    }
  }

  const deviceResult = inspected.find((file) => file.kind === "device" || file.format === DRIVE_FORMATS.device);
  if (identityPayload && deviceResult?.payload) {
    if (deviceResult.payload.deviceId !== identityPayload.createdByDeviceId) {
      schemaFailures.push(
        "Creating-device file deviceId does not match identity createdByDeviceId.",
      );
    }
  }

  const tombstoneResult = inspected.find(
    (file) => file.kind === "tombstones" || file.format === DRIVE_FORMATS.tombstones,
  );
  if (identityPayload && tombstoneResult?.payload) {
    if (tombstoneResult.payload.deviceId !== identityPayload.createdByDeviceId) {
      schemaFailures.push(
        "Tombstone pack deviceId does not match identity createdByDeviceId.",
      );
    }
  }

  const requiredFilesInspected =
    inspected.length === 4 &&
    Boolean(identityFile && snapshotFile && deviceFile && tombstoneFile);

  if (!identityPayload && identityFile && schemaFailures.length === 0) {
    schemaFailures.push("Identity payload could not be validated.");
  }
  if (discoveryFailures.length && integrityFailures.length === 0) {
    integrityFailures.push("Required files were missing, so integrity could not pass.");
  }
  if (!requiredFilesInspected && schemaFailures.length === 0) {
    schemaFailures.push("Required files were missing or invalid, so schema validation could not pass.");
  }

  const discoveryStatus = discoveryFailures.length ? "FAIL" : "PASS";
  const integrityStatus = discoveryFailures.length || integrityFailures.length ? "FAIL" : "PASS";
  const schemaStatus =
    discoveryFailures.length || schemaFailures.length || !requiredFilesInspected ? "FAIL" : "PASS";

  const overallFailed =
    discoveryStatus === "FAIL" || integrityStatus === "FAIL" || schemaStatus === "FAIL";
  const overall = overallFailed ? "FAIL" : "PASS";
  const overallNotes = overallFailed
    ? [
        ...discoveryFailures,
        ...integrityFailures,
        ...schemaFailures,
      ]
    : ["Authentication, discovery, integrity, and schema checks passed for the expected dataset."];

  lastReport = {
    expectedDatasetId: EXPECTED_DATASET_ID,
    categories: [
      authentication,
      category("Dataset discovery", discoveryStatus, [...discoveryNotes, ...discoveryFailures]),
      category(
        "File integrity",
        integrityStatus,
        integrityFailures.length
          ? integrityFailures
          : ["Each downloaded file hash matched appProperties.contentSha256."],
      ),
      category(
        "Schema validation",
        schemaStatus,
        schemaFailures.length
          ? schemaFailures
          : [
              "Identity, snapshot, creating-device, and tombstone payloads matched the expected formats, dataset ID, schemaVersion 4, and relationships.",
            ],
      ),
      category("Overall result", overall, overallNotes),
    ],
    files: inspected.map((file) => ({
      name: file.name,
      hashMatches: file.hashMatches,
      format: file.format,
      schemaVersion: file.schemaVersion,
      actualSha256: file.actualSha256,
    })),
    localRemote: localRemoteSection(joinState, discoveryStatus === "PASS"),
    overall,
  };
  return lastReport;
}
