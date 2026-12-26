import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { discoverModules } from "../../src/core/modules/module-discovery.js";
import {
  createModuleRegistry,
  setModuleRegistry,
} from "../../src/core/modules/module-registry.js";
import { PERMANENT_SYSTEM_IDS } from "../../src/core/modules/system-ids.js";

function validManifest(systemId, overrides = {}) {
  return {
    systemId,
    name: systemId,
    description: `${systemId} module`,
    version: "0.1.0",
    schemaVersion: 1,
    platformApiVersion: "1.0",
    entry: "./index.js",
    ...overrides,
  };
}

function globFor(systemId, manifest = validManifest(systemId), entry = { createModule() {} }) {
  return {
    manifests: {
      [`../../modules/${systemId}/manifest.js`]: { manifest },
    },
    entries: {
      [`../../modules/${systemId}/index.js`]: async () => entry,
    },
  };
}

describe("build-time module discovery", () => {
  it("registers valid modules discovered from glob maps", async () => {
    const chess = globFor("chess");
    const general = globFor("general-learning");
    const discovery = discoverModules({
      manifests: { ...chess.manifests, ...general.manifests },
      entries: { ...chess.entries, ...general.entries },
    });

    assert.deepEqual(
      discovery.modules.map((module) => module.systemId),
      ["chess", "general-learning"],
    );
    assert.equal(discovery.rejected.length, 0);

    const loaded = await discovery.modules[0].loadEntry();
    assert.equal(typeof loaded.createModule, "function");
  });

  it("keeps permanent ids recognised when implementations are missing", () => {
    const registry = setModuleRegistry(createModuleRegistry(discoverModules()));
    for (const systemId of PERMANENT_SYSTEM_IDS) {
      const resolved = registry.resolve(systemId);
      assert.equal(resolved.status, "unavailable");
      assert.equal(resolved.recognised, true);
    }
    assert.equal(registry.resolve("legacy-notebook").status, "unavailable");
    assert.equal(registry.resolve("legacy-notebook").recognised, false);
  });

  it("rejects invalid manifests, incompatible modules, and duplicates", () => {
    const discovery = discoverModules({
      manifests: {
        "../../modules/chess/manifest.js": {
          manifest: validManifest("chess", { name: "" }),
        },
        "../../modules/general-learning/manifest.js": {
          manifest: validManifest("general-learning", {
            platformApiVersion: "9.9",
          }),
        },
        "../../modules/starter/manifest.js": {
          manifest: validManifest("chess"),
        },
        "../../modules/notes/manifest.js": {
          manifest: validManifest("notes"),
        },
        "../../modules/journal/manifest.js": {
          manifest: validManifest("journal"),
        },
      },
      entries: {
        "../../modules/chess/index.js": async () => ({ createModule() {} }),
        "../../modules/general-learning/index.js": async () => ({
          createModule() {},
        }),
        "../../modules/starter/index.js": async () => ({ createModule() {} }),
        "../../modules/notes/index.js": async () => ({ createModule() {} }),
        "../../modules/journal/index.js": async () => ({ createModule() {} }),
      },
    });

    const reasons = Object.fromEntries(
      discovery.rejected.map((entry) => [entry.folderName, entry.reason]),
    );
    assert.equal(reasons.chess, "invalid-manifest");
    assert.equal(reasons["general-learning"], "incompatible");
    assert.equal(reasons.starter, "folder-mismatch");
    assert.deepEqual(
      discovery.modules.map((module) => module.systemId),
      ["journal", "notes"],
    );
  });

  it("rejects a second module that claims an already registered systemId", () => {
    const discovery = discoverModules({
      manifests: {
        "../../modules/chess/manifest.js": { manifest: validManifest("chess") },
        "../../modules/chess-copy/manifest.js": {
          manifest: validManifest("chess"),
        },
      },
      entries: {
        "../../modules/chess/index.js": async () => ({ createModule() {} }),
        "../../modules/chess-copy/index.js": async () => ({ createModule() {} }),
      },
    });

    assert.equal(discovery.modules.length, 1);
    assert.equal(discovery.modules[0].systemId, "chess");
    assert.equal(discovery.rejected[0].reason, "folder-mismatch");
  });

  it("rejects colliding or platform store declarations", () => {
    const chess = globFor(
      "chess",
      validManifest("chess", {
        stores: [
          {
            name: "challenges",
            keyPath: "recordId",
            indexes: [{ name: "byChallengeId", keyPath: "challengeId" }],
          },
        ],
      }),
    );
    const notes = globFor(
      "notes",
      validManifest("notes", {
        stores: [
          {
            name: "sharedEntries",
            keyPath: "recordId",
            indexes: [{ name: "byChallengeId", keyPath: "challengeId" }],
          },
        ],
      }),
    );
    const journal = globFor(
      "journal",
      validManifest("journal", {
        stores: [
          {
            name: "sharedEntries",
            keyPath: "recordId",
            indexes: [{ name: "byChallengeId", keyPath: "challengeId" }],
          },
        ],
      }),
    );

    const discovery = discoverModules({
      manifests: { ...chess.manifests, ...notes.manifests, ...journal.manifests },
      entries: { ...chess.entries, ...notes.entries, ...journal.entries },
    });

    const reasons = Object.fromEntries(
      discovery.rejected.map((entry) => [entry.folderName, entry.reason]),
    );
    assert.equal(reasons.chess, "invalid-manifest");
    assert.equal(reasons.notes, "invalid-manifest");
    assert.equal(reasons.journal, "invalid-manifest");
    assert.deepEqual(discovery.modules, []);
  });
});
