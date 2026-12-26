import {
  assertChallengeContext,
  assertCreateModuleExport,
  assertModuleInstance,
} from "../../sdk/index.js";
import { createModulePlatform } from "./platform-services.js";
import { getModuleRegistry } from "./module-registry.js";

const MODULE_ERROR_FALLBACK = "Learnium could not load the assigned module.";

let activeRuntime = null;

function errorMessage(error, fallback = MODULE_ERROR_FALLBACK) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function clearRoot(root) {
  if (!root) return;
  if (typeof root.replaceChildren === "function") {
    root.replaceChildren();
  } else {
    root.innerHTML = "";
  }
  if (root.dataset) {
    delete root.dataset.systemId;
  }
}

export function createModuleRuntime({
  registry = getModuleRegistry(),
  createPlatform = createModulePlatform,
  getModuleRoot = () =>
    typeof document === "undefined" ? null : document.querySelector("#module-root"),
} = {}) {
  let instance = null;
  let mounted = null;
  let status = "idle";
  let lastError = null;
  let chain = Promise.resolve();

  function snapshot() {
    return {
      status,
      challengeId: mounted?.challengeId ?? null,
      systemId: mounted?.systemId ?? null,
      error: lastError,
    };
  }

  function enqueue(work) {
    const run = chain.then(work, work);
    chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function unmountInternal() {
    const root = getModuleRoot();
    const current = instance;
    instance = null;
    mounted = null;

    if (current) {
      try {
        await current.unmount();
      } catch (error) {
        lastError = errorMessage(error, "Learnium could not unmount the module.");
      }
    }

    clearRoot(root);
    if (status !== "error") {
      status = "idle";
    }
    return snapshot();
  }

  async function mountInternal(challenge, { force = false } = {}) {
    const root = getModuleRoot();
    lastError = null;

    if (!challenge || typeof challenge !== "object") {
      status = "error";
      lastError = "Challenge context is required to mount a module.";
      return snapshot();
    }

    if (
      !force &&
      status === "mounted" &&
      instance &&
      mounted?.challengeId === challenge.challengeId &&
      mounted?.systemId === challenge.systemId
    ) {
      return snapshot();
    }

    await unmountInternal();
    status = "loading";

    const resolved = registry.resolve(challenge.systemId);
    if (resolved.status !== "available" || !resolved.module) {
      status = "unavailable";
      mounted = {
        challengeId: challenge.challengeId,
        systemId: challenge.systemId,
      };
      return snapshot();
    }

    try {
      if (!root) {
        throw new Error("The module workspace root is missing.");
      }

      const entryModule = await resolved.module.loadEntry();
      const createModule = assertCreateModuleExport(entryModule);
      const platform = createPlatform(resolved.module.systemId, {
        challengeId: challenge.challengeId,
      });
      const nextInstance = assertModuleInstance(createModule(platform));
      const context = assertChallengeContext(challenge, resolved.module.systemId);

      if (root.dataset) {
        root.dataset.systemId = resolved.module.systemId;
      }
      root.hidden = false;

      instance = nextInstance;
      await nextInstance.mount({ root, challenge: context });
      mounted = {
        challengeId: context.challengeId,
        systemId: context.systemId,
      };
      status = "mounted";
      return snapshot();
    } catch (error) {
      lastError = errorMessage(error);
      status = "error";
      try {
        if (instance) {
          await instance.unmount();
        }
      } catch {
        // Isolation still clears the module workspace.
      }
      instance = null;
      mounted = {
        challengeId: challenge.challengeId,
        systemId: challenge.systemId,
      };
      clearRoot(root);
      return snapshot();
    }
  }

  return {
    getState: snapshot,

    mount(challenge, options) {
      return enqueue(() => mountInternal(challenge, options));
    },

    remount(challenge) {
      return enqueue(() => mountInternal(challenge, { force: true }));
    },

    unmount() {
      return enqueue(async () => {
        lastError = null;
        status = "idle";
        return unmountInternal();
      });
    },
  };
}

export function setModuleRuntime(runtime) {
  activeRuntime = runtime;
  return activeRuntime;
}

export function getModuleRuntime() {
  if (!activeRuntime) {
    activeRuntime = createModuleRuntime();
  }
  return activeRuntime;
}
