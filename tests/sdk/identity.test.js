import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertFolderMatchesSystemId,
  assertSystemId,
  isValidSystemId,
} from "../../src/sdk/index.js";

describe("SDK identity", () => {
  it("accepts permanent kebab-case ids", () => {
    assert.equal(isValidSystemId("chess"), true);
    assert.equal(isValidSystemId("general-learning"), true);
    assert.equal(assertSystemId("starter"), "starter");
  });

  it("rejects ids derived from display names or invalid shapes", () => {
    assert.equal(isValidSystemId("Chess"), false);
    assert.equal(isValidSystemId("General Learning"), false);
    assert.throws(() => assertSystemId("Chess"), /permanent lowercase kebab-case/);
    assert.throws(() => assertSystemId(""), /permanent lowercase kebab-case/);
  });

  it("requires the folder name to equal systemId", () => {
    assert.equal(assertFolderMatchesSystemId("chess", "chess"), "chess");
    assert.throws(
      () => assertFolderMatchesSystemId("Chess", "chess"),
      /folder name must equal/,
    );
  });
});
