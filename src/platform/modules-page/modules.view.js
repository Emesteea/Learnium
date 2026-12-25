import { listModuleCatalogue } from "../../core/modules/module-catalogue.js";
import { escapeHtml } from "../../shared/utils/escape-html.js";

const MODULE_WORKSPACE_UNAVAILABLE =
  "The specialised module workspace is not available yet.";

const MODULE_DESCRIPTIONS = Object.freeze({
  chess: "Study chess openings, games, and notes.",
  "general-learning": "Organise notes and learning across general topics.",
});

function descriptionFor(systemId) {
  return MODULE_DESCRIPTIONS[systemId] || "Learning module.";
}

function renderModuleEntry(entry) {
  return `
    <li class="module-catalogue-item" data-system-id="${escapeHtml(entry.systemId)}">
      <div class="module-catalogue-card">
        <div class="module-catalogue-heading">
          <h2>${escapeHtml(entry.name)}</h2>
          <code class="module-catalogue-id">${escapeHtml(entry.systemId)}</code>
        </div>
        <p class="module-catalogue-description">${escapeHtml(descriptionFor(entry.systemId))}</p>
        <p class="module-catalogue-unavailable" role="status">${escapeHtml(MODULE_WORKSPACE_UNAVAILABLE)}</p>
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
        <p class="page-lede">Chess and General Learning are listed here. Specialised module workspaces are not yet available.</p>
      </div>
      <ul class="module-catalogue">
        ${entries.map(renderModuleEntry).join("")}
      </ul>
    </section>
  `;
}
