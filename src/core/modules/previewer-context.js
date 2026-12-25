import { freezeChallengeContext } from "../../sdk/challenge-context.js";
import { assertSystemId } from "../../sdk/identity.js";

/**
 * Isolated Module Previewer challenge ids. These are test data only and
 * must never be written to the Core challenge repository.
 */
export const PREVIEWER_TEST_CHALLENGE_PREFIX = "previewer-test-";

export const PREVIEWER_TEST_TITLE = "Previewer test challenge";

export const PREVIEWER_TEST_DESCRIPTION =
  "Test data for the Module Previewer. This is not a stored Learnium challenge.";

export function previewerTestChallengeId(systemId) {
  return `${PREVIEWER_TEST_CHALLENGE_PREFIX}${assertSystemId(systemId)}`;
}

export function isPreviewerTestChallengeId(challengeId) {
  return (
    typeof challengeId === "string" &&
    challengeId.startsWith(PREVIEWER_TEST_CHALLENGE_PREFIX)
  );
}

export function createPreviewerTestChallenge(systemId) {
  const id = assertSystemId(systemId);
  return freezeChallengeContext({
    challengeId: previewerTestChallengeId(id),
    systemId: id,
    title: PREVIEWER_TEST_TITLE,
    status: "active",
    description: PREVIEWER_TEST_DESCRIPTION,
  });
}
