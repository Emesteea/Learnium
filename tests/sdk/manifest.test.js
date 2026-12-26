import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  defineManifest,
  validateManifest,
} from "../../src/sdk/index.js";

const validManifest = {
  systemId: "starter",
  name: "Starter Module",
  description: "Official starter.",
  version: "0.1.0",
  schemaVersion: 1,
  platformApiVersion: "1.0",
  entry: "./index.js",
};

describe("SDK manifest", () => {
  it("accepts a complete compatible manifest", () => {
    const result = validateManifest(validManifest);
    assert.equal(result.ok, true);
    assert.equal(result.manifest.systemId, "starter");
    assert.equal(Object.isFrozen(result.manifest), true);
  });

  it("keeps module release, schema, and platform API versions distinct", () => {
    const manifest = defineManifest(validManifest);
    assert.equal(manifest.version, "0.1.0");
    assert.equal(manifest.schemaVersion, 1);
    assert.equal(manifest.platformApiVersion, "1.0");
  });

  it("rejects missing fields, bad versions, and incompatible API versions", () => {
    assert.equal(validateManifest({ ...validManifest, name: "" }).ok, false);
    assert.equal(validateManifest({ ...validManifest, version: "1" }).ok, false);
    assert.equal(validateManifest({ ...validManifest, schemaVersion: 0 }).ok, false);
    assert.equal(
      validateManifest({ ...validManifest, platformApiVersion: "2.0" }).ok,
      false,
    );
    assert.equal(
      validateManifest({ ...validManifest, entry: "../index.js" }).ok,
      false,
    );
  });

  it("preserves a validated optional stores declaration", () => {
    const result = validateManifest({
      ...validManifest,
      stores: [
        {
          name: "starterEntries",
          keyPath: "recordId",
          indexes: [{ name: "byChallengeId", keyPath: "challengeId" }],
        },
      ],
    });
    assert.equal(result.ok, true);
    assert.equal(result.manifest.stores[0].name, "starterEntries");
    assert.equal(Object.isFrozen(result.manifest.stores), true);
  });

  it("rejects an invalid optional stores declaration", () => {
    assert.equal(
      validateManifest({
        ...validManifest,
        stores: [{ name: "starterEntries", keyPath: "id", indexes: [] }],
      }).ok,
      false,
    );
  });
});
