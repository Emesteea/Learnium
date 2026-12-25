import { runStartupGate } from "./startup-gate.js";
import { mountAppShell } from "./app-shell.js";
import { startRouter } from "./router.js";

export async function startApp() {
  await runStartupGate();
  mountAppShell();
  startRouter();
}
