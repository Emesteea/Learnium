import { getModuleRegistry } from "./module-registry.js";

/**
 * Create-form options come from discovered and registered modules.
 * Display names come from the module manifest, never from a hardcoded pair.
 */
export function listRegisteredAvailableModules() {
  return getModuleRegistry()
    .list()
    .map((module) => ({
      systemId: module.systemId,
      name:
        module.manifest && typeof module.manifest.name === "string" && module.manifest.name.trim()
          ? module.manifest.name.trim()
          : module.systemId,
    }));
}

export function isRegisteredAvailableModule(systemId) {
  return getModuleRegistry().has(systemId);
}
