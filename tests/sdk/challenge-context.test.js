import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertChallengeContext,
  validateChallengeContext,
} from "../../src/sdk/index.js";

const challenge = {
  challengeId: "challenge-1",
  systemId: "starter",
  title: "Study notes",
  status: "active",
  description: "Optional",
};

describe("SDK challenge context", () => {
  it("accepts a matching challenge snapshot", () => {
    const snapshot = assertChallengeContext(challenge, "starter");
    assert.equal(snapshot.challengeId, "challenge-1");
    assert.equal(Object.isFrozen(snapshot), true);
  });

  it("rejects a mismatched module id or invalid status", () => {
    assert.equal(validateChallengeContext(challenge, "chess").ok, false);
    assert.equal(
      validateChallengeContext({ ...challenge, status: "paused" }, "starter").ok,
      false,
    );
  });
});
