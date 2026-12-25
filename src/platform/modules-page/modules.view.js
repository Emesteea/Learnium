import { listModuleCatalogue } from "../../core/modules/module-catalogue.js";
import { isModuleAvailable } from "../../core/modules/module-registry.js";
import { escapeHtml } from "../../shared/utils/escape-html.js";

const MODULE_WORKSPACE_UNAVAILABLE =
  "The specialised module workspace is unavailable.";
const MODULE_WORKSPACE_AVAILABLE =
  "This module is installed and can open from a challenge workspace.";

const MODULE_DESCRIPTIONS = Object.freeze({
  chess: "Study chess openings, games, and notes.",
  "general-learning": "Organise notes and learning across general topics.",
});

function descriptionFor(systemId) {
  return MODULE_DESCRIPTIONS[systemId] || "Learning module.";
}

function renderModuleEntry(entry) {
  const available = isModuleAvailable(entry.systemId);
  const status = available
    ? MODULE_WORKSPACE_AVAILABLE
    : MODULE_WORKSPACE_UNAVAILABLE;

  return `
    <li class="module-catalogue-item" data-system-id="${escapeHtml(entry.systemId)}">
      <div class="module-catalogue-card">
        <div class="module-catalogue-heading">
          <h2>${escapeHtml(entry.name)}</h2>
          <code class="module-catalogue-id">${escapeHtml(entry.systemId)}</code>
        </div>
        <p class="module-catalogue-description">${escapeHtml(descriptionFor(entry.systemId))}</p>
        <p class="module-catalogue-unavailable" role="status">${escapeHtml(status)}</p>
      </div>
    </li>
  `;
}

export function renderModulesPage(root) {
  const entries = listModuleCatalogue();

  root.innerHTML = `
    <section class="platform-page">
      <div class="page-heading">
        <div class="eyebrow">Learnium</div>
        <h1>Modules</h1>
        <p class="page-lede">Chess and General Learning stay the permanent module ids. Open a challenge to use an installed module.</p>
        <p class="previewer-entry">
          <a class="text-link" href="#/previewer">Open Module Previewer</a>
        </p>
      </div>
      <ul class="module-catalogue">
        ${entries.map(renderModuleEntry).join("")}
      </ul>
    </section>
  `;
}
