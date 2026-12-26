import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { discoverModules } from "../../src/core/modules/module-discovery.js";
import { createModuleRegistry } from "../../src/core/modules/module-registry.js";
import { createModuleRuntime } from "../../src/core/modules/module-runtime.js";
import { createModulePreviewer } from "../../src/core/modules/module-previewer.js";
import { listPreviewerModules } from "../../src/core/modules/previewer-catalogue.js";
import {
  PREVIEWER_TEST_DESCRIPTION,
  PREVIEWER_TEST_TITLE,
  createPreviewerTestChallenge,
  isPreviewerTestChallengeId,
} from "../../src/core/modules/previewer-context.js";
import {
  createInMemoryModulePlatform,
  resetModulePlatformStores,
} from "../../src/core/modules/platform-services.js";
import { createFakeRoot } from "../helpers/install-template.js";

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

async function loadInstalled(systemId) {
  const manifest = await import(`../../src/modules/${systemId}/manifest.js`);
  return {
    manifests: {
      [`../../modules/${systemId}/manifest.js`]: manifest,
    },
    entries: {
      [`../../modules/${systemId}/index.js`]: () =>
        import(`../../src/modules/${systemId}/index.js`),
    },
  };
}

async function createPreviewerFor(systemIds, root, extraDiscovery = {}) {
  const globs = await Promise.all(systemIds.map(loadInstalled));
  const discovery = discoverModules({
    manifests: Object.assign(
      {},
      ...globs.map((item) => item.manifests),
      extraDiscovery.manifests || {},
    ),
    entries: Object.assign(
      {},
      ...globs.map((item) => item.entries),
      extraDiscovery.entries || {},
    ),
  });
  const registry = createModuleRegistry(discovery);
  const runtime = createModuleRuntime({
    registry,
    createPlatform: (systemId) =>
      createInMemoryModulePlatform(systemId, {
        notify() {},
        log() {},
      }),
    getModuleRoot: () => root,
  });
  return {
    discovery,
    registry,
    runtime,
    previewer: createModulePreviewer({ registry, runtime }),
  };
}

describe("module previewer", () => {
  it("lists discovered modules with manifest, compatibility, and availability", async () => {
    const root = createFakeRoot();
    const { registry, previewer } = await createPreviewerFor(
      ["chess", "general-learning"],
      root,
      {
        manifests: {
          "../../modules/legacy-notes/manifest.js": {
            manifest: validManifest("legacy-notes", {
              platformApiVersion: "9.9",
            }),
          },
        },
        entries: {
          "../../modules/legacy-notes/index.js": async () => ({
            createModule() {},
          }),
        },
      },
    );

    const listed = previewer.list();
    const chess = listed.find((item) => item.systemId === "chess" && item.available);
    const rejected = listed.find((item) => item.folderName === "legacy-notes");

    assert.equal(chess.available, true);
    assert.equal(chess.compatible, true);
    assert.equal(chess.manifest.systemId, "chess");
    assert.equal(chess.manifest.platformApiVersion, "1.0");
    assert.equal(rejected.available, false);
    assert.equal(rejected.compatible, false);
    assert.equal(rejected.reason, "incompatible");
    assert.equal(registry.has("chess"), true);
    assert.deepEqual(
      listPreviewerModules(registry)
        .filter((item) => item.available)
        .map((item) => item.systemId),
      ["chess", "general-learning"],
    );
  });

  it("selects a module and prepares an isolated test challenge context", async () => {
    const root = createFakeRoot();
    const { previewer } = await createPreviewerFor(["chess"], root);

    const selected = previewer.select("chess");
    assert.equal(selected.selected.systemId, "chess");
    assert.equal(selected.challenge.challengeId, "previewer-test-chess");
    assert.equal(selected.challenge.title, PREVIEWER_TEST_TITLE);
    assert.equal(selected.challenge.description, PREVIEWER_TEST_DESCRIPTION);
    assert.equal(isPreviewerTestChallengeId(selected.challenge.challengeId), true);
    assert.equal(Object.isFrozen(selected.challenge), true);
    assert.deepEqual(createPreviewerTestChallenge("chess"), selected.challenge);
  });

  it("loads a selected module through the production Runtime lifecycle", async () => {
    resetModulePlatformStores();
    const root = createFakeRoot();
    const { previewer, runtime } = await createPreviewerFor(["chess"], root);

    previewer.select("chess");
    const loaded = await previewer.load();

    assert.equal(loaded.status, "mounted");
    assert.equal(runtime.getState().status, "mounted");
    assert.equal(runtime.getState().challengeId, "previewer-test-chess");
    assert.match(root.innerHTML, /Previewer test challenge/);
    assert.match(root.innerHTML, /Chess Notebook/);
    assert.match(root.innerHTML, /previewer-test-chess/);
    assert.match(root.innerHTML, /Export challenge data/);
    assert.match(root.innerHTML, /Download import template/);
    assert.equal(root.listenerCount(), 3);
  });

  it("does not remount when the same module is loaded twice", async () => {
    resetModulePlatformStores();
    const root = createFakeRoot();
    const { previewer } = await createPreviewerFor(["chess"], root);

    previewer.select("chess");
    await previewer.load();
    const duplicate = await previewer.load();

    assert.equal(duplicate.status, "mounted");
    assert.equal(root.listenerCount(), 3);
    assert.match(root.innerHTML, /Chess Notebook/);
  });

  it("switches modules by unmounting the previous preview", async () => {
    resetModulePlatformStores();
    const root = createFakeRoot();
    const { previewer } = await createPreviewerFor(
      ["chess", "general-learning"],
      root,
    );

    previewer.select("chess");
    await previewer.load();
    assert.match(root.innerHTML, /Chess Notebook/);

    await previewer.unload();
    previewer.select("general-learning");
    const switched = await previewer.load();

    assert.equal(switched.status, "mounted");
    assert.equal(switched.challenge.challengeId, "previewer-test-general-learning");
    assert.match(root.innerHTML, /General Learning reference module/);
    assert.doesNotMatch(root.innerHTML, /Chess Notebook/);
    assert.equal(root.listenerCount(), 2);
  });

  it("unloads and cleans up module UI and listeners", async () => {
    resetModulePlatformStores();
    const root = createFakeRoot();
    const { previewer, runtime } = await createPreviewerFor(["chess"], root);

    previewer.select("chess");
    await previewer.load();
    const unloaded = await previewer.unload();

    assert.equal(unloaded.status, "idle");
    assert.equal(runtime.getState().status, "idle");
    assert.equal(root.innerHTML, "");
    assert.equal(root.listenerCount(), 0);
  });

  it("keeps previewer test records isolated from real challenge records", async () => {
    resetModulePlatformStores();
    const root = createFakeRoot();
    const { previewer, runtime } = await createPreviewerFor(["chess"], root);
    const platform = createInMemoryModulePlatform("chess", { notify() {}, log() {} });

    await platform.storage.put({
      challengeId: "real-challenge-a",
      kind: "chess-notes",
      notes: [{ id: "n1", text: "Real note", createdAt: "2026-12-25T00:00:00.000Z" }],
    });

    previewer.select("chess");
    await previewer.load();
    await platform.storage.put({
      challengeId: "previewer-test-chess",
      kind: "chess-notes",
      notes: [{ id: "n2", text: "Preview note", createdAt: "2026-12-25T00:00:00.000Z" }],
    });

    const realRecord = await platform.storage.get("real-challenge-a");
    const previewRecord = await platform.storage.get("previewer-test-chess");
    assert.equal(realRecord.notes[0].text, "Real note");
    assert.equal(previewRecord.notes[0].text, "Preview note");

    await previewer.unload();
    const mounted = await runtime.mount({
      challengeId: "real-challenge-a",
      systemId: "chess",
      title: "Openings",
      status: "active",
    });
    assert.equal(mounted.status, "mounted");
    assert.match(root.innerHTML, /Openings/);
    assert.match(root.innerHTML, /Real note/);
    assert.doesNotMatch(root.innerHTML, /Preview note/);
    assert.doesNotMatch(root.innerHTML, /Previewer test challenge/);
  });

  it("reports unavailable modules without mounting them", async () => {
    const root = createFakeRoot();
    const registry = createModuleRegistry();
    const runtime = createModuleRuntime({
      registry,
      getModuleRoot: () => root,
    });
    const previewer = createModulePreviewer({ registry, runtime });

    const listed = previewer.list();
    assert.equal(
      listed.some((item) => item.systemId === "chess" && item.missing),
      true,
    );

    previewer.select("chess");
    const state = await previewer.load();
    assert.equal(state.status, "unavailable");
    assert.equal(runtime.getState().status, "idle");
    assert.equal(root.innerHTML, "");
  });

  it("isolates a previewer mount failure and still unloads cleanly", async () => {
    const root = createFakeRoot();
    const discovery = discoverModules({
      manifests: {
        "../../modules/chess/manifest.js": {
          manifest: validManifest("chess", { name: "Chess" }),
        },
      },
      entries: {
        "../../modules/chess/index.js": async () => ({
          createModule() {
            return {
              async mount() {
                throw new Error("Preview module exploded.");
              },
              async unmount() {
                root.replaceChildren();
              },
            };
          },
        }),
      },
    });
    const registry = createModuleRegistry(discovery);
    const runtime = createModuleRuntime({
      registry,
      createPlatform: (systemId) =>
        createInMemoryModulePlatform(systemId, { notify() {}, log() {} }),
      getModuleRoot: () => root,
    });
    const previewer = createModulePreviewer({ registry, runtime });

    previewer.select("chess");
    const failed = await previewer.load();
    assert.equal(failed.status, "error");
    assert.match(failed.error, /Preview module exploded/);
    assert.equal(root.innerHTML, "");

    const unloaded = await previewer.unload();
    assert.equal(unloaded.status, "idle");
    assert.equal(runtime.getState().status, "idle");
  });

  it("unmounts on leave so a later challenge workspace can mount", async () => {
    resetModulePlatformStores();
    const root = createFakeRoot();
    const { previewer, runtime } = await createPreviewerFor(["chess"], root);

    previewer.select("chess");
    await previewer.load();
    await previewer.unload();

    const challengeState = await runtime.mount({
      challengeId: "challenge-a",
      systemId: "chess",
      title: "Openings",
      status: "active",
      description: "Study the Italian",
    });

    assert.equal(challengeState.status, "mounted");
    assert.equal(runtime.getState().challengeId, "challenge-a");
    assert.match(root.innerHTML, /Openings/);
    assert.doesNotMatch(root.innerHTML, /Previewer test challenge/);
  });
});
