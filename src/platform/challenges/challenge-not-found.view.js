import { escapeHtml } from "../../shared/utils/escape-html.js";

const LIST_HREF = "#/challenges";

export function renderChallengeNotFound(root) {
  root.innerHTML = `
    <section class="platform-page">
      <div class="page-heading">
        <div class="eyebrow">Learnium</div>
        <h1>Challenge not found</h1>
        <p class="page-lede">That challenge is not available.</p>
      </div>
      <p><a class="text-link" href="${LIST_HREF}">${escapeHtml("Return to Challenges")}</a></p>
    </section>
  `;
}
