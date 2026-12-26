import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createInMemoryModulePlatform,
  resetModulePlatformStores,
} from "../../src/core/modules/platform-services.js";
import { validatePlatform } from "../../src/sdk/platform-services.js";

describe("authorised platform services", () => {
  it("scopes in-memory storage by systemId and challengeId", async () => {
    resetModulePlatformStores();
    const chess = createInMemoryModulePlatform("chess", { notify() {}, log() {} });
    const general = createInMemoryModulePlatform("general-learning", {
      notify() {},
      log() {},
    });

    assert.equal(validatePlatform(chess, "chess").ok, true);
    assert.equal(chess.indexedDB, undefined);
    assert.equal(chess.database, undefined);

    await chess.storage.put({ challengeId: "c1", notes: ["chess"] });
    await general.storage.put({ challengeId: "c1", notes: ["general"] });

    assert.deepEqual((await chess.storage.get("c1")).notes, ["chess"]);
    assert.deepEqual((await general.storage.get("c1")).notes, ["general"]);
    assert.equal((await chess.storage.list()).length, 1);
  });
});
