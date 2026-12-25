import { getModuleRegistry } from "./module-registry.js";
import { getModuleRuntime } from "./module-runtime.js";
import {
  findPreviewerModule,
  listPreviewerModules,
} from "./previewer-catalogue.js";
import { createPreviewerTestChallenge } from "./previewer-context.js";

const LOAD_ERROR_FALLBACK = "Learnium could not load the selected module.";

/**
 * Developer Module Previewer controller. Mounts through the production
 * Runtime and platform services with an isolated test challenge context.
 */
export function createModulePreviewer({
  registry = getModuleRegistry(),
  runtime = getModuleRuntime(),
} = {}) {
  let selectedKey = null;
  let status = "idle";
  let lastError = null;
  let challenge = null;

  function modules() {
    return listPreviewerModules(registry);
  }

  function selectedModule() {
    if (!selectedKey) return null;
    return modules().find((item) => item.key === selectedKey) || null;
  }

  function snapshot() {
    return {
      modules: modules(),
      selectedKey,
      selected: selectedModule(),
      challenge,
      status,
      error: lastError,
      runtime: runtime.getState(),
    };
  }

  function select(keyOrSystemId) {
    const list = modules();
    const match =
      list.find((item) => item.key === keyOrSystemId) ||
      list.find((item) => item.available && item.systemId === keyOrSystemId) ||
      list.find((item) => item.systemId === keyOrSystemId) ||
      null;

    selectedKey = match?.key ?? null;
    lastError = match ? null : "That module is not in the previewer list.";
    if (!match) {
      status = "idle";
      challenge = null;
    } else {
      challenge = createPreviewerTestChallengeSafe(match.systemId);
      if (status !== "mounted" && status !== "loading") {
        status = "idle";
      }
    }
    return snapshot();
  }

  async function load() {
    const selected = selectedModule();
    lastError = null;

    if (!selected) {
      status = "idle";
      lastError = "Select a module before loading the previewer.";
      challenge = null;
      return snapshot();
    }

    if (!selected.available) {
      await runtime.unmount();
      challenge = selected.systemId
        ? createPreviewerTestChallengeSafe(selected.systemId)
        : null;
      status = "unavailable";
      lastError = selected.reasonLabel || "The selected module is unavailable.";
      return snapshot();
    }

    const nextChallenge = createPreviewerTestChallenge(selected.systemId);
    const current = runtime.getState();
    if (
      status === "mounted" &&
      current.status === "mounted" &&
      current.challengeId === nextChallenge.challengeId &&
      current.systemId === nextChallenge.systemId
    ) {
      challenge = nextChallenge;
      return snapshot();
    }

    status = "loading";
    challenge = nextChallenge;
    const moduleState = await runtime.mount(nextChallenge);
    challenge = nextChallenge;

    if (moduleState.status === "mounted") {
      status = "mounted";
      lastError = null;
      return snapshot();
    }

    status = moduleState.status === "unavailable" ? "unavailable" : "error";
    lastError = moduleState.error || LOAD_ERROR_FALLBACK;
    return snapshot();
  }

  async function unload() {
    lastError = null;
    await runtime.unmount();
    const selected = selectedModule();
    challenge = selected
      ? createPreviewerTestChallengeSafe(selected.systemId)
      : null;
    status = "idle";
    return snapshot();
  }

  return {
    getState: snapshot,
    list: modules,
    select,
    load,
    unload,
    find: (systemId) => findPreviewerModule(systemId, registry),
  };
}

function createPreviewerTestChallengeSafe(systemId) {
  try {
    return createPreviewerTestChallenge(systemId);
  } catch {
    return null;
  }
}
