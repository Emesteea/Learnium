import { runStartupGate } from "./startup-gate.js";
import { mountAppShell } from "./app-shell.js";
import { startRouter } from "./router.js";

export async function startApp() {
  const startup = await runStartupGate();
  mountAppShell({
    storageError: startup.storage?.available === false ? startup.storage.error : null,
  });
  startRouter();
}
