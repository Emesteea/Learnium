import { runStartupGate } from "./startup-gate.js";
import { mountAppShell, showStorageError } from "./app-shell.js";
import { startRouter } from "./router.js";
import { installDiscoveredModules } from "../core/modules/install-discovered-modules.js";
import { subscribeStorageStatus } from "../core/database/learnium-db.js";
import { scanIntegrity } from "../core/database/integrity.js";
import { syncModuleAvailability } from "../core/database/module-availability.js";
import { ensureSyncMeta } from "../core/database/sync-meta.js";
import { startSyncRuntime } from "../core/sync/sync-engine.js";

export async function startApp() {
  const startup = await runStartupGate();
  const installed = installDiscoveredModules();
  if (startup.storage?.available) {
    try {
      await ensureSyncMeta();
      await syncModuleAvailability(installed.registry);
      await scanIntegrity();
    } catch {
      await scanIntegrity();
    }
  }
  mountAppShell({
    storageError: startup.storage?.available === false ? startup.storage.error : null,
  });
  subscribeStorageStatus((status) => {
    if (status.reloadRequired || status.available === false) {
      showStorageError(
        status.error?.message ||
          "Learnium storage changed in another tab. Reload this page to continue.",
      );
    }
  });
  startRouter();
  startSyncRuntime();
}
