import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { discoverModules } from "../../src/core/modules/module-discovery.js";
import { createModuleRegistry } from "../../src/core/modules/module-registry.js";
import { createModuleRuntime } from "../../src/core/modules/module-runtime.js";
import {
  createInMemoryModulePlatform,
  resetModulePlatformStores,
} from "../../src/core/modules/platform-services.js";
import { createFakeRoot } from "../helpers/install-template.js";

function challenge(overrides = {}) {
  return {
    challengeId: "challenge-a",
    systemId: "chess",
    title: "Openings",
    status: "active",
    description: "Study the Italian",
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

function createRuntimeFor(systemIds, root) {
  return Promise.all(systemIds.map(loadInstalled)).then((globs) => {
    const discovery = discoverModules({
      manifests: Object.assign({}, ...globs.map((item) => item.manifests)),
      entries: Object.assign({}, ...globs.map((item) => item.entries)),
    });
    const registry = createModuleRegistry(discovery);
    return createModuleRuntime({
      registry,
      createPlatform: (systemId) =>
        createInMemoryModulePlatform(systemId, {
          notify() {},
          log() {},
        }),
      getModuleRoot: () => root,
    });
  });
}

describe("module runtime", () => {
  it("loads, mounts, and unmounts a discovered reference module", async () => {
    resetModulePlatformStores();
    const root = createFakeRoot();
    const runtime = await createRuntimeFor(["chess"], root);

    const mounted = await runtime.mount(challenge());
    assert.equal(mounted.status, "mounted");
    assert.match(root.innerHTML, /Openings/);
    assert.match(root.innerHTML, /Chess reference module/);
    assert.equal(root.listenerCount(), 2);

    const duplicate = await runtime.mount(challenge());
    assert.equal(duplicate.status, "mounted");
    assert.equal(root.listenerCount(), 2);

    await runtime.unmount();
    assert.equal(runtime.getState().status, "idle");
    assert.equal(root.innerHTML, "");
    assert.equal(root.listenerCount(), 0);
  });

  it("unmounts the previous module before mounting the next challenge", async () => {
    resetModulePlatformStores();
    const root = createFakeRoot();
    const runtime = await createRuntimeFor(["chess", "general-learning"], root);

    await runtime.mount(challenge());
    assert.match(root.innerHTML, /Chess reference module/);

    await runtime.mount(
      challenge({
        challengeId: "challenge-b",
        systemId: "general-learning",
        title: "Spanish notes",
      }),
    );
    assert.match(root.innerHTML, /Spanish notes/);
    assert.match(root.innerHTML, /General Learning reference module/);
    assert.doesNotMatch(root.innerHTML, /Chess reference module/);
    assert.equal(root.listenerCount(), 2);
  });

  it("gives two challenges on the same module isolated contexts and records", async () => {
    resetModulePlatformStores();
    const root = createFakeRoot();
    const runtime = await createRuntimeFor(["chess"], root);
    const platform = createInMemoryModulePlatform("chess", { notify() {}, log() {} });

    await runtime.mount(challenge());
    await platform.storage.put({
      challengeId: "challenge-a",
      kind: "chess-notes",
      notes: [{ id: "n1", text: "A only", createdAt: "2026-12-25T00:00:00.000Z" }],
    });

    await runtime.mount(
      challenge({
        challengeId: "challenge-b",
        title: "Endgames",
      }),
    );
    assert.match(root.innerHTML, /Endgames/);
    assert.doesNotMatch(root.innerHTML, /Openings/);
    assert.match(root.innerHTML, /No notes for this challenge yet/);

    const first = await platform.storage.get("challenge-a");
    const second = await platform.storage.get("challenge-b");
    assert.equal(first.notes[0].text, "A only");
    assert.equal(second, undefined);
  });

  it("shows unavailable for a missing module and keeps the challenge id", async () => {
    const root = createFakeRoot();
    const runtime = createModuleRuntime({
      registry: createModuleRegistry(),
      getModuleRoot: () => root,
    });

    const state = await runtime.mount(
      challenge({ systemId: "legacy-notebook", title: "Kept challenge" }),
    );
    assert.equal(state.status, "unavailable");
    assert.equal(state.challengeId, "challenge-a");
    assert.equal(state.systemId, "legacy-notebook");
    assert.equal(root.innerHTML, "");
  });

  it("isolates a mount failure and still unmounts cleanly", async () => {
    const root = createFakeRoot();
    const discovery = discoverModules({
      manifests: {
        "../../modules/chess/manifest.js": {
          manifest: {
            systemId: "chess",
            name: "Chess",
            description: "Broken module",
            version: "0.1.0",
            schemaVersion: 1,
            platformApiVersion: "1.0",
            entry: "./index.js",
          },
        },
      },
      entries: {
        "../../modules/chess/index.js": async () => ({
          createModule() {
            return {
              async mount() {
                throw new Error("Module exploded.");
              },
              async unmount() {
                root.replaceChildren();
              },
            };
          },
        }),
      },
    });
    const runtime = createModuleRuntime({
      registry: createModuleRegistry(discovery),
      createPlatform: (systemId) =>
        createInMemoryModulePlatform(systemId, { notify() {}, log() {} }),
      getModuleRoot: () => root,
    });

    const state = await runtime.mount(challenge());
    assert.equal(state.status, "error");
    assert.match(state.error, /Module exploded/);
    assert.equal(root.innerHTML, "");

    await runtime.unmount();
    assert.equal(runtime.getState().status, "idle");
  });
});
