import { renderPlatformNav } from "../platform/navigation/platform-nav.js";

function renderStorageError(storageError) {
  const existing = document.querySelector("#storage-error");
  if (!storageError) {
    existing?.remove();
    return;
  }

  const banner = existing ?? document.createElement("div");
  banner.id = "storage-error";
  banner.className = "storage-error";
  banner.setAttribute("role", "alert");
  banner.textContent = storageError;

  if (!existing) {
    const platformRoot = document.querySelector("#platform-root");
    platformRoot?.parentNode?.insertBefore(banner, platformRoot);
  }
}

export function mountAppShell({ storageError } = {}) {
  const topbar = document.querySelector("#platform-topbar");
  const platformRoot = document.querySelector("#platform-root");
  const moduleRoot = document.querySelector("#module-root");

  if (!topbar || !platformRoot || !moduleRoot) {
    throw new Error("Learnium shell roots are missing.");
  }

  renderPlatformNav(topbar);
  renderStorageError(storageError);
  platformRoot.hidden = false;
  moduleRoot.hidden = true;
  moduleRoot.replaceChildren();
}

export function showStorageError(storageError) {
  renderStorageError(storageError);
}

export function showPlatformWorkspace() {
  const shell = document.querySelector("#app-shell");
  const platformRoot = document.querySelector("#platform-root");
  const moduleRoot = document.querySelector("#module-root");
  shell?.classList.remove("is-challenge-workspace");
  platformRoot.hidden = false;
  moduleRoot.hidden = true;
  moduleRoot.replaceChildren();
  if (moduleRoot.dataset) {
    delete moduleRoot.dataset.systemId;
  }
}

export function showChallengeWorkspace(systemId) {
  const shell = document.querySelector("#app-shell");
  const platformRoot = document.querySelector("#platform-root");
  const moduleRoot = document.querySelector("#module-root");
  shell?.classList.add("is-challenge-workspace");
  platformRoot.hidden = false;
  moduleRoot.hidden = false;
  moduleRoot.classList.add("module-workspace");
  if (systemId) {
    moduleRoot.dataset.systemId = systemId;
  } else if (moduleRoot.dataset) {
    delete moduleRoot.dataset.systemId;
  }
}

export function hideModuleWorkspace() {
  const moduleRoot = document.querySelector("#module-root");
  if (!moduleRoot) return;
  moduleRoot.hidden = true;
  moduleRoot.replaceChildren();
  if (moduleRoot.dataset) {
    delete moduleRoot.dataset.systemId;
  }
}
