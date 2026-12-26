import { downloadLearniumExport } from "../../core/database/json-export.js";
import { getLastIntegrityReport } from "../../core/database/integrity.js";
import { escapeHtml } from "../../shared/utils/escape-html.js";

export function renderHelp(root) {
  const report = getLastIntegrityReport();
  const scanSummary =
    !report
      ? "Integrity scan has not run."
      : report.status === "failed"
        ? `Integrity scan failed: ${report.error}`
        : report.status === "clean"
          ? "Integrity scan found no issues."
          : `Integrity scan reported ${report.issues.length} issue${
              report.issues.length === 1 ? "" : "s"
            }. Records were not changed.`;

  root.innerHTML = `
    <section class="platform-page">
      <div class="page-heading">
        <div class="eyebrow">Learnium</div>
        <h1>Help</h1>
        <p class="page-lede">Download a local JSON snapshot of Learnium data. This is a recovery export, not a restore or backup manager.</p>
      </div>
      <div class="placeholder-panel">
        <p>${escapeHtml(scanSummary)}</p>
        <div class="challenge-form-actions">
          <button type="button" class="button-link" data-export-json>Download JSON export</button>
        </div>
        <p class="challenge-form-error" data-export-error hidden role="alert"></p>
        <p data-export-status hidden role="status"></p>
      </div>
    </section>
  `;

  const button = root.querySelector("[data-export-json]");
  const errorNode = root.querySelector("[data-export-error]");
  const statusNode = root.querySelector("[data-export-status]");

  button?.addEventListener("click", async () => {
    errorNode.hidden = true;
    statusNode.hidden = true;
    button.disabled = true;
    try {
      const exported = await downloadLearniumExport();
      statusNode.hidden = false;
      statusNode.textContent = `Downloaded ${exported.filename}.`;
    } catch (error) {
      errorNode.hidden = false;
      errorNode.textContent =
        error instanceof Error && error.message
          ? error.message
          : "Learnium could not download the JSON export.";
    } finally {
      button.disabled = false;
    }
  });
}
