import { cp, mkdtemp, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export function getRepoRoot() {
  return repoRoot;
}

export async function installTemplateForTest() {
  const root = await mkdtemp(path.join(tmpdir(), "learnium-module-"));
  const sdkTarget = path.join(root, "src", "sdk");
  const moduleTarget = path.join(root, "src", "modules", "starter");

  await mkdir(path.dirname(sdkTarget), { recursive: true });
  await mkdir(path.dirname(moduleTarget), { recursive: true });
  await cp(path.join(repoRoot, "src", "sdk"), sdkTarget, { recursive: true });
  await cp(path.join(repoRoot, "templates", "official-module"), moduleTarget, {
    recursive: true,
  });

  return {
    root,
    moduleDir: moduleTarget,
    entryUrl: pathToFileURL(path.join(moduleTarget, "index.js")).href,
    manifestUrl: pathToFileURL(path.join(moduleTarget, "manifest.js")).href,
  };
}

export function createFakePlatform(systemId = "starter") {
  const records = new Map();
  const notices = [];
  const logs = [];

  return {
    platformApiVersion: "1.0",
    systemId,
    storage: {
      async get(challengeId) {
        const record = records.get(challengeId);
        return record ? structuredClone(record) : undefined;
      },
      async put(record) {
        records.set(record.challengeId, structuredClone(record));
        return structuredClone(record);
      },
      async delete(challengeId) {
        records.delete(challengeId);
      },
      async list() {
        return [...records.values()].map((record) => structuredClone(record));
      },
    },
    notify(message) {
      notices.push(message);
    },
    log(level, message, detail) {
      logs.push({ level, message, detail });
    },
    notices,
    logs,
    records,
  };
}

export function createFakeRoot() {
  const listeners = new Map();

  return {
    innerHTML: "",
    addEventListener(type, handler) {
      listeners.set(type, handler);
    },
    removeEventListener(type, handler) {
      if (listeners.get(type) === handler) {
        listeners.delete(type);
      }
    },
    replaceChildren() {
      this.innerHTML = "";
    },
    listenerCount() {
      return listeners.size;
    },
  };
}
