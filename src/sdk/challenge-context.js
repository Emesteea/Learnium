import { CHALLENGE_STATUSES } from "./constants.js";
import {
  MODULE_ERROR_CODES,
  createContractError,
} from "./errors.js";
import { isValidSystemId } from "./identity.js";

function fail(message, details) {
  throw createContractError(
    MODULE_ERROR_CODES.INVALID_CHALLENGE,
    message,
    details,
  );
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim() !== "";
}

export function validateChallengeContext(challenge, moduleSystemId) {
  const errors = [];

  if (!challenge || typeof challenge !== "object" || Array.isArray(challenge)) {
    return {
      ok: false,
      errors: ["Challenge context must be an object."],
      challenge: null,
    };
  }

  if (!isNonEmptyString(challenge.challengeId)) {
    errors.push("Challenge context challengeId is required.");
  }

  if (!isValidSystemId(challenge.systemId)) {
    errors.push("Challenge context systemId must be a permanent module id.");
  }

  if (
    moduleSystemId !== undefined &&
    challenge.systemId !== moduleSystemId
  ) {
    errors.push("Challenge context systemId must match the mounted module.");
  }

  if (!isNonEmptyString(challenge.title)) {
    errors.push("Challenge context title is required.");
  }

  if (!CHALLENGE_STATUSES.includes(challenge.status)) {
    errors.push("Challenge context status must be active or completed.");
  }

  if (
    challenge.description !== undefined &&
    typeof challenge.description !== "string"
  ) {
    errors.push("Challenge context description must be a string when present.");
  }

  if (errors.length > 0) {
    return { ok: false, errors, challenge: null };
  }

  return {
    ok: true,
    errors: [],
    challenge: freezeChallengeContext(challenge),
  };
}

export function freezeChallengeContext(challenge) {
  const snapshot = {
    challengeId: challenge.challengeId.trim(),
    systemId: challenge.systemId,
    title: challenge.title.trim(),
    status: challenge.status,
  };

  if (challenge.description !== undefined) {
    snapshot.description = challenge.description;
  }

  return Object.freeze(snapshot);
}

export function assertChallengeContext(challenge, moduleSystemId) {
  const result = validateChallengeContext(challenge, moduleSystemId);
  if (!result.ok) {
    fail(result.errors.join(" "), { errors: result.errors });
  }
  return result.challenge;
}
