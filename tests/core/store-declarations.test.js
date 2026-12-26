import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  collectDeclaredStores,
  validateDeclaredStores,
} from "../../src/core/database/store-declarations.js";

const validStore = {
  name: "starterEntries",
  keyPath: "recordId",
  indexes: [{ name: "byChallengeId", keyPath: "challengeId" }],
};

describe("declared module stores", () => {
  it("accepts a valid optional declaration", () => {
    const result = validateDeclaredStores([validStore], "starter");
    assert.equal(result.ok, true);
    assert.equal(result.stores[0].name, "starterEntries");
  });

  it("rejects platform collisions and official store mismatches", () => {
    assert.equal(
      validateDeclaredStores([{ ...validStore, name: "challenges" }], "starter").ok,
      false,
    );
    assert.equal(
      validateDeclaredStores([{ ...validStore, name: "glEntries" }], "chess").ok,
      false,
    );
  });

  it("rejects duplicate store names across modules", () => {
    const result = collectDeclaredStores([
      { systemId: "notes", manifest: { stores: [validStore] } },
      { systemId: "journal", manifest: { stores: [validStore] } },
    ]);
    assert.equal(result.ok, false);
  });
});
