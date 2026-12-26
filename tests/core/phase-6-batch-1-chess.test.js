import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import { discoverModules } from "../../src/core/modules/module-discovery.js";
import { createModuleRegistry } from "../../src/core/modules/module-registry.js";
import { createModuleRuntime } from "../../src/core/modules/module-runtime.js";
import {
  createInMemoryModulePlatform,
  resetModulePlatformStores,
} from "../../src/core/modules/platform-services.js";
import { createModule } from "../../src/modules/chess/index.js";
import { manifest } from "../../src/modules/chess/manifest.js";
import { createChessStoragePort } from "../../src/modules/chess/services/storage-port.js";
import { createFakeRoot, getRepoRoot } from "../helpers/install-template.js";

const FORBIDDEN_IMPORT = /from\s+["'][^"']*(?:src\/)?(?:core|app|platform)\//;

async function collectJs(dir, files = []) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectJs(fullPath, files);
    } else if (entry.name.endsWith(".js")) {
      files.push(fullPath);
    }
  }
  return files;
}

function chessChallenge(overrides = {}) {
  return {
    challengeId: "challenge-chess-1",
    systemId: "chess",
    title: "Italian Game",
    status: "active",
    description: "Study the main lines",
    ...overrides,
  };
}

describe("Phase 6 Batch 1 Chess module", () => {
  it("registers the Chess Notebook manifest for permanent id chess", async () => {
    const loadedManifest = await import("../../src/modules/chess/manifest.js");
    const discovery = discoverModules({
      manifests: {
        "../../modules/chess/manifest.js": loadedManifest,
      },
      entries: {
        "../../modules/chess/index.js": () =>
          import("../../src/modules/chess/index.js"),
      },
    });

    assert.equal(discovery.rejected.length, 0);
    assert.equal(discovery.modules.length, 1);
    assert.equal(discovery.modules[0].systemId, "chess");
    assert.equal(manifest.systemId, "chess");
    assert.equal(manifest.version, "1.2.0");
    assert.equal(manifest.schemaVersion, 1);
    assert.equal(manifest.platformApiVersion, "1.0");
    assert.equal(createModuleRegistry(discovery).has("chess"), true);
  });

  it("mounts with the Learnium challenge snapshot and unmounts cleanly", async () => {
    resetModulePlatformStores();
    const root = createFakeRoot();
    const platform = createInMemoryModulePlatform("chess", {
      notify() {},
      log() {},
    });
    const instance = createModule(platform);

    await instance.mount({ root, challenge: chessChallenge() });
    assert.match(root.innerHTML, /Chess Notebook/);
    assert.match(root.innerHTML, /Italian Game/);
    assert.match(root.innerHTML, /challenge-chess-1/);
    assert.match(root.innerHTML, /Study the main lines/);
    assert.match(root.innerHTML, /Learnium Core/);
    assert.equal(root.listenerCount(), 3);

    await instance.unmount();
    assert.equal(root.innerHTML, "");
    assert.equal(root.listenerCount(), 0);
  });

  it("rejects a challenge snapshot from another module", async () => {
    const platform = createInMemoryModulePlatform("chess", {
      notify() {},
      log() {},
    });
    const instance = createModule(platform);
    await assert.rejects(
      () =>
        instance.mount({
          root: createFakeRoot(),
          challenge: chessChallenge({ systemId: "general-learning" }),
        }),
      /systemId must match the mounted module/,
    );
  });

  it("keeps notes on the mounted challenge through platform storage", async () => {
    resetModulePlatformStores();
    const root = createFakeRoot();
    const discovery = discoverModules({
      manifests: {
        "../../modules/chess/manifest.js": await import(
          "../../src/modules/chess/manifest.js"
        ),
      },
      entries: {
        "../../modules/chess/index.js": () =>
          import("../../src/modules/chess/index.js"),
      },
    });
    const runtime = createModuleRuntime({
      registry: createModuleRegistry(discovery),
      createPlatform: (systemId) =>
        createInMemoryModulePlatform(systemId, { notify() {}, log() {} }),
      getModuleRoot: () => root,
    });
    const platform = createInMemoryModulePlatform("chess", {
      notify() {},
      log() {},
    });

    await runtime.mount(chessChallenge());
    await platform.storage.put({
      challengeId: "challenge-chess-1",
      kind: "chess-notes",
      notes: [
        {
          id: "n1",
          text: "Keep this note",
          createdAt: "2026-12-26T00:00:00.000Z",
        },
      ],
    });
    await runtime.remount(chessChallenge());
    assert.match(root.innerHTML, /Keep this note/);

    await runtime.mount(
      chessChallenge({
        challengeId: "challenge-chess-2",
        title: "Endgames",
        description: "",
      }),
    );
    assert.match(root.innerHTML, /Endgames/);
    assert.doesNotMatch(root.innerHTML, /Keep this note/);
    assert.match(root.innerHTML, /No notes for this challenge yet/);
  });

  it("routes storage through platform.storage and never opens IndexedDB", async () => {
    const calls = [];
    const storage = createChessStoragePort({
      storage: {
        async get(challengeId) {
          calls.push(["get", challengeId]);
          return undefined;
        },
        async put(record) {
          calls.push(["put", record.challengeId]);
          return record;
        },
        async delete(challengeId) {
          calls.push(["delete", challengeId]);
        },
        async list() {
          calls.push(["list"]);
          return [];
        },
      },
    });

    await storage.get("challenge-chess-1");
    await storage.put({ challengeId: "challenge-chess-1", kind: "chess-notes", notes: [] });
    await storage.list();
    await storage.delete("challenge-chess-1");
    assert.deepEqual(calls, [
      ["get", "challenge-chess-1"],
      ["put", "challenge-chess-1"],
      ["list"],
      ["delete", "challenge-chess-1"],
    ]);

    const repoRoot = getRepoRoot();
    const files = await collectJs(path.join(repoRoot, "src", "modules", "chess"));
    for (const file of files) {
      const source = await readFile(file, "utf8");
      assert.equal(
        FORBIDDEN_IMPORT.test(source),
        false,
        `${file} must not import Core, app, or platform internals`,
      );
      assert.equal(source.includes("indexedDB.open"), false, `${file} must not open IndexedDB`);
      assert.equal(source.includes("learnium-local"), false, `${file} must not open learnium-local`);
      assert.equal(
        source.includes("chess-notebook-local"),
        false,
        `${file} must not open chess-notebook-local`,
      );
      assert.equal(source.includes("googleapis.com"), false, `${file} must not call Google APIs`);
    }
  });
});
