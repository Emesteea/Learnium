import { renderPlatformNav } from "../platform/navigation/platform-nav.js";

export function mountAppShell() {
  const topbar = document.querySelector("#platform-topbar");
  const platformRoot = document.querySelector("#platform-root");
  const moduleRoot = document.querySelector("#module-root");

  if (!topbar || !platformRoot || !moduleRoot) {
    throw new Error("Learnium shell roots are missing.");
  }

  renderPlatformNav(topbar);
  platformRoot.hidden = false;
  moduleRoot.hidden = true;
  moduleRoot.replaceChildren();
}

export function showPlatformWorkspace() {
  const platformRoot = document.querySelector("#platform-root");
  const moduleRoot = document.querySelector("#module-root");
  platformRoot.hidden = false;
  moduleRoot.hidden = true;
  moduleRoot.replaceChildren();
}
