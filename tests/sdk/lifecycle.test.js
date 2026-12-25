import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertCreateModuleExport,
  assertModuleInstance,
  validateModuleInstance,
} from "../../src/sdk/index.js";

describe("SDK lifecycle", () => {
  it("requires createModule(platform) and mount/unmount", () => {
    const createModule = () => ({
      mount() {},
      unmount() {},
    });

    assert.equal(assertCreateModuleExport({ createModule }), createModule);
    assert.equal(validateModuleInstance(createModule()).ok, true);
    assert.doesNotThrow(() => assertModuleInstance(createModule()));
  });

  it("does not execute lifecycle methods", () => {
    let mounted = false;
    const instance = {
      mount() {
        mounted = true;
      },
      unmount() {},
    };

    assertModuleInstance(instance);
    assert.equal(mounted, false);
  });

  it("rejects a missing entry export or lifecycle method", () => {
    assert.throws(() => assertCreateModuleExport({}), /createModule/);
    assert.equal(validateModuleInstance({ mount() {} }).ok, false);
  });
});
