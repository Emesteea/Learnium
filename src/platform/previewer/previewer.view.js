import {
  hideModuleWorkspace,
  showChallengeWorkspace,
} from "../../app/app-shell.js";
import { createModulePreviewer } from "../../core/modules/module-previewer.js";
import { escapeHtml } from "../../shared/utils/escape-html.js";

const MODULES_HREF = "#/modules";
const STORAGE_NOTICE =
  "Previewer notes use in-memory platform storage. They are test data, are not saved to IndexedDB, and disappear on reload.";
const TEST_CONTEXT_NOTICE =
  "This preview uses an isolated test challenge. Real challenge records are not opened or changed.";
const LOADING_MESSAGE = "Loading the selected module…";
const UNAVAILABLE_MESSAGE = "The selected module is unavailable.";
const ERROR_FALLBACK = "Learnium could not load the selected module.";

let renderGeneration = 0;

function currentHashPath() {
  const raw = String(window.location.hash || "").replace(/^#/, "");
  if (!raw || raw === "/") return "/";
  return raw.startsWith("/") ? raw : `/${raw}`;
}

function isPreviewerPath() {
  return /^\/previewer\/?$/.test(currentHashPath());
}

function canUpdate(root, generation) {
  return generation === renderGeneration && isPreviewerPath() && root.isConnected;
}

function availabilityLabel(item) {
  if (item.available) return "Available";
  if (item.rejected) return item.reasonLabel || "Rejected";
  return "Unavailable";
}

function compatibilityLabel(item) {
  if (item.compatible === true) return "Compatible";
  if (item.compatible === false) return "Incompatible";
  return "Unknown";
}

function statusMessage(state) {
  if (state.status === "loading") return LOADING_MESSAGE;
  if (state.status === "unavailable") {
    return state.error || UNAVAILABLE_MESSAGE;
  }
  if (state.status === "error") return state.error || ERROR_FALLBACK;
  return "";
}

function renderManifest(item) {
  if (!item?.manifest) {
    return `<p class="previewer-empty-manifest">No accepted manifest is available for this entry.</p>`;
  }

  const manifest = item.manifest;
  return `
    <dl class="challenge-workspace-details previewer-manifest">
      <div>
        <dt>systemId</dt>
        <dd><code>${escapeHtml(manifest.systemId)}</code></dd>
      </div>
      <div>
        <dt>Name</dt>
        <dd>${escapeHtml(manifest.name)}</dd>
      </div>
      <div>
        <dt>Description</dt>
        <dd>${escapeHtml(manifest.description)}</dd>
      </div>
      <div>
        <dt>version</dt>
        <dd>${escapeHtml(manifest.version)}</dd>
      </div>
      <div>
        <dt>schemaVersion</dt>
        <dd>${escapeHtml(String(manifest.schemaVersion))}</dd>
      </div>
      <div>
        <dt>platformApiVersion</dt>
        <dd>${escapeHtml(manifest.platformApiVersion)}</dd>
      </div>
      <div>
        <dt>entry</dt>
        <dd><code>${escapeHtml(manifest.entry)}</code></dd>
      </div>
    </dl>
  `;
}

function renderChallengeContext(challenge) {
  if (!challenge) {
    return `<p class="previewer-context-empty">Select an available module to prepare the isolated test challenge.</p>`;
  }

  return `
    <dl class="challenge-workspace-details previewer-context" data-previewer-context>
      <div>
        <dt>challengeId</dt>
        <dd><code>${escapeHtml(challenge.challengeId)}</code></dd>
      </div>
      <div>
        <dt>systemId</dt>
        <dd><code>${escapeHtml(challenge.systemId)}</code></dd>
      </div>
      <div>
        <dt>Title</dt>
        <dd>${escapeHtml(challenge.title)}</dd>
      </div>
      <div>
        <dt>Status</dt>
        <dd>${escapeHtml(challenge.status)}</dd>
      </div>
      <div>
        <dt>Description</dt>
        <dd>${escapeHtml(challenge.description || "")}</dd>
      </div>
    </dl>
  `;
}

function renderModuleButton(item, selectedKey) {
  const selected = item.key === selectedKey;
  return `
    <li class="previewer-module-item">
      <button
        class="previewer-module-button${selected ? " is-selected" : ""}"
        type="button"
        data-previewer-select="${escapeHtml(item.key)}"
        aria-pressed="${selected ? "true" : "false"}"
      >
        <span class="previewer-module-heading">
          <strong>${escapeHtml(item.name)}</strong>
          <code>${escapeHtml(item.systemId)}</code>
        </span>
        <span class="previewer-module-meta">
          <span class="challenge-status">${escapeHtml(availabilityLabel(item))}</span>
          <span class="${item.compatible === false ? "challenge-unavailable" : "challenge-module"}">${escapeHtml(compatibilityLabel(item))}</span>
        </span>
      </button>
    </li>
  `;
}

function renderPage(state) {
  const selected = state.selected;
  const message = statusMessage(state);
  const canLoad = Boolean(selected?.available) && state.status !== "loading";
  const canUnload = state.status === "mounted" || state.status === "loading" || state.status === "error";
  const messageMarkup = message
    ? `<p class="challenge-module-unavailable" data-previewer-status role="${
        state.status === "error" ? "alert" : "status"
      }">${escapeHtml(message)}</p>`
    : "";

  return `
    <section class="platform-page previewer-page">
      <div class="page-heading">
        <div class="eyebrow">Learnium</div>
        <h1>Module Previewer</h1>
        <p class="page-lede">Developer tool for inspecting discovered modules and mounting one through the production Runtime.</p>
      </div>
      <div class="placeholder-panel previewer-banner" role="status">
        <p>${escapeHtml(TEST_CONTEXT_NOTICE)}</p>
        <p>${escapeHtml(STORAGE_NOTICE)}</p>
      </div>
      <div class="previewer-layout">
        <div class="previewer-list-panel">
          <h2>Discovered modules</h2>
          <ul class="previewer-module-list">
            ${state.modules.map((item) => renderModuleButton(item, state.selectedKey)).join("")}
          </ul>
        </div>
        <div class="placeholder-panel previewer-detail-panel">
          ${
            selected
              ? `
            <div class="previewer-detail-heading">
              <h2>${escapeHtml(selected.name)}</h2>
              <code class="module-catalogue-id">${escapeHtml(selected.systemId)}</code>
            </div>
            <p class="module-catalogue-description">${escapeHtml(selected.description)}</p>
            <p class="previewer-flags">
              <span class="challenge-status">${escapeHtml(availabilityLabel(selected))}</span>
              <span class="${selected.compatible === false ? "challenge-unavailable" : "challenge-module"}">${escapeHtml(compatibilityLabel(selected))}</span>
            </p>
            ${renderManifest(selected)}
            <h3>Test challenge context</h3>
            ${renderChallengeContext(state.challenge)}
            ${messageMarkup}
            <div class="challenge-workspace-actions">
              <button class="button-link" type="button" data-action="load-preview" ${canLoad ? "" : "disabled"}>Load module</button>
              <button class="button-secondary" type="button" data-action="unload-preview" ${canUnload ? "" : "disabled"}>Unload module</button>
              <a class="text-link" href="${MODULES_HREF}">Return to Modules</a>
            </div>
          `
              : `
            <h2>Select a module</h2>
            <p>Choose a discovered module to inspect its manifest, compatibility, and availability.</p>
            <p class="challenge-workspace-return">
              <a class="text-link" href="${MODULES_HREF}">Return to Modules</a>
            </p>
          `
          }
        </div>
      </div>
    </section>
  `;
}

function bindPreviewer(root, generation, previewer) {
  root.querySelectorAll("[data-previewer-select]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!canUpdate(root, generation)) return;
      const key = button.getAttribute("data-previewer-select");
      const previous = previewer.getState();
      previewer.select(key);
      const selected = previewer.getState().selected;

      if (
        previous.status === "mounted" &&
        previous.selected?.systemId !== selected?.systemId
      ) {
        await previewer.unload();
        previewer.select(key);
      }

      if (!canUpdate(root, generation)) return;
      hideModuleWorkspace();
      root.innerHTML = renderPage(previewer.getState());
      bindPreviewer(root, generation, previewer);
    });
  });

  root.querySelector('[data-action="load-preview"]')?.addEventListener("click", async () => {
    if (!canUpdate(root, generation)) return;
    const loadingState = previewer.getState();
    root.innerHTML = renderPage({ ...loadingState, status: "loading" });
    bindPreviewer(root, generation, previewer);

    const selected = previewer.getState().selected;
    if (selected?.available) {
      showChallengeWorkspace(selected.systemId);
    }

    const state = await previewer.load();
    if (!canUpdate(root, generation)) return;

    if (state.status === "mounted") {
      showChallengeWorkspace(state.selected.systemId);
    } else {
      hideModuleWorkspace();
    }

    root.innerHTML = renderPage(state);
    bindPreviewer(root, generation, previewer);
  });

  root.querySelector('[data-action="unload-preview"]')?.addEventListener("click", async () => {
    if (!canUpdate(root, generation)) return;
    const state = await previewer.unload();
    if (!canUpdate(root, generation)) return;
    hideModuleWorkspace();
    root.innerHTML = renderPage(state);
    bindPreviewer(root, generation, previewer);
  });
}

export function renderModulePreviewer(root) {
  const generation = ++renderGeneration;
  hideModuleWorkspace();
  const previewer = createModulePreviewer();
  const state = previewer.getState();
  root.innerHTML = renderPage(state);
  bindPreviewer(root, generation, previewer);
}
