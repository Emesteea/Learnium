import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertApprovedPlatformService,
  assertPlatform,
  listApprovedPlatformServices,
  validatePlatform,
} from "../../src/sdk/index.js";
import { createFakePlatform } from "../helpers/install-template.js";

describe("SDK platform services", () => {
  it("lists only the approved module-facing services", () => {
    assert.deepEqual(listApprovedPlatformServices(), [
      "storage",
      "notify",
      "log",
    ]);
  });

  it("accepts a scoped platform object", () => {
    const platform = createFakePlatform("starter");
    assert.equal(assertPlatform(platform, "starter"), platform);
  });

  it("rejects raw database access and unapproved services", () => {
    const platform = createFakePlatform("starter");
    platform.indexedDB = {};
    assert.equal(validatePlatform(platform, "starter").ok, false);
    assert.throws(
      () => assertApprovedPlatformService("database"),
      /not an approved module platform service/,
    );
  });
});
