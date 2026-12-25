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

export function showPlatformWorkspace() {
  const platformRoot = document.querySelector("#platform-root");
  const moduleRoot = document.querySelector("#module-root");
  platformRoot.hidden = false;
  moduleRoot.hidden = true;
  moduleRoot.replaceChildren();
}
