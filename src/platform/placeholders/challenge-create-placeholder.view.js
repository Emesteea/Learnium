import { escapeHtml } from "../../shared/utils/escape-html.js";
import { UNDER_CONSTRUCTION_MESSAGE } from "./under-construction.view.js";

export function renderChallengeCreatePlaceholder(root) {
  root.innerHTML = `
    <section class="platform-page">
      <div class="page-heading">
        <div class="eyebrow">Learnium</div>
        <h1>Create challenge</h1>
        <p class="page-lede">Reserved route for creating a challenge.</p>
      </div>
      <div class="placeholder-panel" role="status">
        <p>${escapeHtml(UNDER_CONSTRUCTION_MESSAGE)}</p>
      </div>
    </section>
  `;
}
