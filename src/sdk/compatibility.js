import { PLATFORM_API_VERSION } from "./constants.js";
import {
  MODULE_ERROR_CODES,
  createContractError,
} from "./errors.js";

export function isCompatiblePlatformApiVersion(
  platformApiVersion,
  corePlatformApiVersion = PLATFORM_API_VERSION,
) {
  return (
    typeof platformApiVersion === "string" &&
    platformApiVersion === corePlatformApiVersion
  );
}

export function assertCompatiblePlatformApiVersion(
  platformApiVersion,
  corePlatformApiVersion = PLATFORM_API_VERSION,
) {
  if (!isCompatiblePlatformApiVersion(platformApiVersion, corePlatformApiVersion)) {
    throw createContractError(
      MODULE_ERROR_CODES.INCOMPATIBLE_API,
      `platformApiVersion must match Core exactly (${corePlatformApiVersion}).`,
      { platformApiVersion, corePlatformApiVersion },
    );
  }
  return platformApiVersion;
}

export function isCompatibleManifest(
  manifest,
  corePlatformApiVersion = PLATFORM_API_VERSION,
) {
  return Boolean(
    manifest &&
      isCompatiblePlatformApiVersion(
        manifest.platformApiVersion,
        corePlatformApiVersion,
      ),
  );
}

export function assertCompatibleManifest(
  manifest,
  corePlatformApiVersion = PLATFORM_API_VERSION,
) {
  if (!manifest || typeof manifest !== "object") {
    throw createContractError(
      MODULE_ERROR_CODES.INVALID_MANIFEST,
      "A module manifest is required for compatibility checks.",
    );
  }
  return assertCompatiblePlatformApiVersion(
    manifest.platformApiVersion,
    corePlatformApiVersion,
  );
}
