import { isDatasetIdentityFile, isLearniumFile } from "../drive/drive-adapter.js";

export function classifyFirstConnection({
  localHasData,
  files = [],
}) {
  const learniumFiles = files.filter(isLearniumFile);
  const identityFiles = files.filter(isDatasetIdentityFile);
  const validIdentities = identityFiles.filter(
    (file) => file.appProperties?.datasetId && file.appProperties?.contentSha256,
  );

  if (identityFiles.length > 1 || validIdentities.length > 1) {
    return {
      action: "choose-dataset",
      identityFiles,
      learniumFiles,
    };
  }

  if (identityFiles.length === 1 && validIdentities.length === 0) {
    return {
      action: "incomplete-remote",
      identityFiles,
      learniumFiles,
    };
  }

  if (learniumFiles.length > 0 && identityFiles.length === 0) {
    return {
      action: "incomplete-remote",
      identityFiles,
      learniumFiles,
    };
  }

  if (!localHasData && identityFiles.length === 0) {
    return { action: "publish-empty", identityFiles, learniumFiles };
  }
  if (localHasData && identityFiles.length === 0) {
    return { action: "publish-local", identityFiles, learniumFiles };
  }
  if (!localHasData && validIdentities.length === 1) {
    return {
      action: "restore-remote",
      identityFiles: validIdentities,
      learniumFiles,
    };
  }
  if (localHasData && validIdentities.length === 1) {
    return {
      action: "join-required",
      identityFiles: validIdentities,
      learniumFiles,
    };
  }

  return { action: "incomplete-remote", identityFiles, learniumFiles };
}
