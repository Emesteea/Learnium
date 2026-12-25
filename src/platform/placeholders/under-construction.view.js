import { escapeHtml } from "../../shared/utils/escape-html.js";

export const UNDER_CONSTRUCTION_MESSAGE =
  "This feature is not available yet. It is under construction.";

export function renderUnderConstruction(root, { eyebrow, title, lede }) {
  root.innerHTML = `
    <section class="platform-page">
      <div class="page-heading">
        <div class="eyebrow">${escapeHtml(eyebrow)}</div>
        <h1>${escapeHtml(title)}</h1>
        <p class="page-lede">${escapeHtml(lede)}</p>
      </div>
      <div class="placeholder-panel" role="status">
        <p>${escapeHtml(UNDER_CONSTRUCTION_MESSAGE)}</p>
      </div>
    </section>
  `;
}
