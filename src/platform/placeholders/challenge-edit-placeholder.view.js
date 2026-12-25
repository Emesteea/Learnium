import { escapeHtml } from "../../shared/utils/escape-html.js";
import { UNDER_CONSTRUCTION_MESSAGE } from "./under-construction.view.js";

export function renderChallengeEditPlaceholder(root, challengeId) {
  root.innerHTML = `
    <section class="platform-page">
      <div class="page-heading">
        <div class="eyebrow">Learnium</div>
        <h1>Edit challenge</h1>
        <p class="page-lede">Reserved route for editing challenge <code>${escapeHtml(challengeId)}</code>.</p>
      </div>
      <div class="placeholder-panel" role="status">
        <p>${escapeHtml(UNDER_CONSTRUCTION_MESSAGE)}</p>
      </div>
    </section>
  `;
}
