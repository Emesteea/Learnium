import { runStartupGate } from "./startup-gate.js";
import { mountAppShell, showStorageError } from "./app-shell.js";
import { startRouter } from "./router.js";
import { installDiscoveredModules } from "../core/modules/install-discovered-modules.js";
import { subscribeStorageStatus } from "../core/database/learnium-db.js";

export async function startApp() {
  const startup = await runStartupGate();
  installDiscoveredModules();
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
}
