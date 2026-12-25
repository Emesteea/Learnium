import { runStartupGate } from "./startup-gate.js";
import { mountAppShell } from "./app-shell.js";
import { startRouter } from "./router.js";
import { installDiscoveredModules } from "../core/modules/install-discovered-modules.js";

export async function startApp() {
  const startup = await runStartupGate();
  installDiscoveredModules();
  mountAppShell({
    storageError: startup.storage?.available === false ? startup.storage.error : null,
  });
  startRouter();
}
