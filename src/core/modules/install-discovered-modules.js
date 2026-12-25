import { discoverModules } from "./module-discovery.js";
import { createModuleRegistry, setModuleRegistry } from "./module-registry.js";
import { createModuleRuntime, setModuleRuntime } from "./module-runtime.js";
import {
  entryLoaders,
  manifestModules,
  styleModules,
} from "./vite-module-globs.js";

export function installDiscoveredModules() {
  // Touch discovered styles so Vite includes module CSS in the build.
  void styleModules;

  const discovery = discoverModules({
    manifests: manifestModules,
    entries: entryLoaders,
  });
  const registry = setModuleRegistry(createModuleRegistry(discovery));
  const runtime = setModuleRuntime(createModuleRuntime({ registry }));

  return { discovery, registry, runtime };
}
