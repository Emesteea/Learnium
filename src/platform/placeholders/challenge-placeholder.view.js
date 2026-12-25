import { escapeHtml } from "../../shared/utils/escape-html.js";
import { UNDER_CONSTRUCTION_MESSAGE } from "./under-construction.view.js";

export function renderChallengePlaceholder(root, challengeId) {
  root.innerHTML = `
    <section class="platform-page">
      <div class="page-heading">
        <div class="eyebrow">Learnium</div>
        <h1>Challenge workspace</h1>
        <p class="page-lede">Reserved route for challenge <code>${escapeHtml(challengeId)}</code>.</p>
      </div>
      <div class="placeholder-panel" role="status">
        <p>${escapeHtml(UNDER_CONSTRUCTION_MESSAGE)}</p>
      </div>
    </section>
  `;
}
