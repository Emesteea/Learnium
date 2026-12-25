import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PLATFORM_API_VERSION,
  assertCompatibleManifest,
  isCompatiblePlatformApiVersion,
} from "../../src/sdk/index.js";

describe("SDK compatibility", () => {
  it("requires an exact platform API match", () => {
    assert.equal(PLATFORM_API_VERSION, "1.0");
    assert.equal(isCompatiblePlatformApiVersion("1.0"), true);
    assert.equal(isCompatiblePlatformApiVersion("1.0.0"), false);
    assert.equal(
      assertCompatibleManifest({ platformApiVersion: "1.0" }),
      "1.0",
    );
    assert.throws(
      () => assertCompatibleManifest({ platformApiVersion: "1.1" }),
      /must match Core exactly/,
    );
  });
});
