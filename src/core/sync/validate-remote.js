import { sha256Hex } from "./content-hash.js";

export const DRIVE_FORMATS = Object.freeze({
  dataset: "learnium-drive-dataset",
  device: "learnium-drive-device",
  journal: "learnium-drive-journal",
  tombstones: "learnium-drive-tombstones",
  snapshot: "learnium-drive-snapshot",
});

export async function parseAndValidateRemoteFile({
  bytes,
  expectedSha256,
  expectedFormat,
  datasetId,
  schemaVersion = 4,
}) {
  const text = typeof bytes === "string" ? bytes : new TextDecoder().decode(bytes);
  const actualSha256 = await sha256Hex(text);
  if (expectedSha256 && actualSha256 !== expectedSha256) {
    return {
      ok: false,
      error: "Remote file hash does not match.",
      actualSha256,
    };
  }

  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return { ok: false, error: "Remote file is not valid JSON.", actualSha256 };
  }

  if (!payload || typeof payload !== "object") {
    return { ok: false, error: "Remote file is not a JSON object.", actualSha256 };
  }
  if (expectedFormat && payload.format !== expectedFormat) {
    return { ok: false, error: "Remote file format is not recognised.", actualSha256 };
  }
  if (datasetId && payload.datasetId && payload.datasetId !== datasetId) {
    return { ok: false, error: "Remote file dataset id does not match.", actualSha256 };
  }
  if (
    payload.schemaVersion != null &&
    Number(payload.schemaVersion) > Number(schemaVersion)
  ) {
    return { ok: false, error: "Remote file schema is newer than this app.", actualSha256 };
  }

  return { ok: true, payload, actualSha256, text };
}
