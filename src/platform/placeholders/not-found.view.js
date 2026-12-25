import { escapeHtml } from "../../shared/utils/escape-html.js";

export function renderNotFound(root) {
  root.innerHTML = `
    <section class="platform-page">
      <div class="page-heading">
        <div class="eyebrow">Learnium</div>
        <h1>Page not found</h1>
        <p class="page-lede">That Learnium page is not available.</p>
      </div>
      <p><a class="text-link" href="#/">${escapeHtml("Return to Dashboard")}</a></p>
    </section>
  `;
}
