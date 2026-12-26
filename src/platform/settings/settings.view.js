import {
  connectDrive,
  disconnectDrive,
  driveConnectionErrorMessage,
  getDriveConnectionState,
  prepareDriveConnection,
  reconnectDrive,
} from "../../core/drive/drive-connection.js";
import { getConflict, listOpenConflicts, resolveConflict } from "../../core/sync/conflicts.js";
import {
  exportConsistencyReport,
  formatConsistencyReport,
  getLastConsistencyReport,
  runDatasetConsistencyComparison,
} from "../../core/sync/dataset-consistency.js";
import {
  formatDriveDiagnosticReport,
  getLastDriveDiagnosticReport,
  runDriveDatasetDiagnostic,
} from "../../core/sync/drive-dataset-diagnostic.js";
import {
  chooseDataset,
  getSyncEngineState,
  joinWithoutReplacing,
  keepDatasetsSeparate,
  refreshSyncEngineState,
} from "../../core/sync/sync-engine.js";
import { escapeHtml } from "../../shared/utils/escape-html.js";

let diagnosticRunning = false;
let consistencyRunning = false;

function statusLabel(state) {
  if (!state.configured) return "Configuration missing";
  if (state.reauthorising || state.status === "reauthorising") return "Reauthorising";
  if (state.connecting || state.status === "connecting") return "Connecting";
  if (state.connected && state.status === "connected") return "Connected";
  if (state.status === "reconnect-required" || state.expired) return "Reconnect required";
  if (state.status === "disconnected-by-user") return "Disconnected by user";
  if (state.status === "authentication-failed" || state.status === "error") {
    return "Authentication failed";
  }
  return "Disconnected";
}

function datasetLabel(state) {
  if (!state.connected) return "Not checked";
  if (!state.dataset?.detected) return "No dataset identity file detected";
  if (state.dataset.count > 1) {
    return `${state.dataset.count} dataset identity files detected`;
  }
  const datasetId = state.dataset.datasets[0]?.datasetId;
  return datasetId
    ? `Dataset identity file detected (${datasetId})`
    : "Dataset identity file detected";
}

function errorText(state) {
  return state.driveError?.message || state.error?.message || "";
}

function renderConflictList(conflicts) {
  if (!conflicts.length) {
    return `<p class="settings-note" data-sync-conflicts-empty>No open conflicts.</p>`;
  }
  return `
    <ul class="settings-conflict-list" data-sync-conflicts>
      ${conflicts
        .map(
          (conflict) => `
            <li>
              <button type="button" class="text-link" data-conflict-open="${escapeHtml(
                conflict.conflictId,
              )}">
                ${escapeHtml(conflict.entityType)} ${escapeHtml(conflict.entityId)}
              </button>
              <span>local r${escapeHtml(String(conflict.localRevision ?? "—"))} · remote r${escapeHtml(
                String(conflict.remoteRevision ?? "—"),
              )}</span>
              <span>${escapeHtml(conflict.localDeviceId || "local")} / ${escapeHtml(
                conflict.remoteDeviceId || "remote",
              )}</span>
            </li>
          `,
        )
        .join("")}
    </ul>
  `;
}

function renderConsistencyReport(report) {
  if (consistencyRunning) {
    return `<p class="settings-note" data-consistency-running>Running read-only local versus remote comparison…</p>`;
  }
  if (!report) {
    return `<p class="settings-note" data-consistency-empty>No consistency report yet.</p>`;
  }
  return `
    <div class="settings-diagnostic-report" data-consistency-report data-consistency-status="${escapeHtml(
      report.status,
    )}">
      <p class="settings-note">Status: <strong data-consistency-status-label>${escapeHtml(
        report.status,
      )}</strong></p>
      <pre data-consistency-text>${escapeHtml(formatConsistencyReport(report))}</pre>
    </div>
  `;
}

function renderDiagnosticReport(report) {
  if (diagnosticRunning) {
    return `<p class="settings-note" data-drive-diagnostic-running>Running read-only Drive verification…</p>`;
  }
  if (!report) {
    return `<p class="settings-note" data-drive-diagnostic-empty>No diagnostic report yet.</p>`;
  }

  return `
    <div class="settings-diagnostic-report" data-drive-diagnostic-report data-drive-diagnostic-overall="${escapeHtml(
      report.overall,
    )}">
      <dl class="settings-status">
        ${report.categories
          .map(
            (item) => `
              <div>
                <dt>${escapeHtml(item.name)}</dt>
                <dd data-drive-diagnostic-category="${escapeHtml(item.name)}">${escapeHtml(
                  item.status,
                )}</dd>
              </div>
            `,
          )
          .join("")}
      </dl>
      <pre data-drive-diagnostic-text>${escapeHtml(formatDriveDiagnosticReport(report))}</pre>
    </div>
  `;
}

function renderSettingsMarkup(root, state, sync, conflicts, openConflict) {
  const error = errorText(state);
  const busy = Boolean(state.connecting || state.reauthorising);
  const connectDisabled = !state.configured || busy || state.connected;
  const reconnectEnabled =
    state.configured &&
    !busy &&
    (!state.connected ||
      state.expired ||
      state.status === "error" ||
      state.status === "reconnect-required" ||
      state.status === "authentication-failed" ||
      state.status === "disconnected-by-user");
  const disconnectDisabled = !state.connected || busy;
  const joinRequired = sync.syncStatus === "join-required";
  const chooseDatasetState = sync.syncStatus === "choose-dataset";

  root.innerHTML = `
    <section class="platform-page">
      <div class="page-heading">
        <div class="eyebrow">Learnium</div>
        <h1>Settings</h1>
        <p class="page-lede">Connect Google Drive to sync Learnium’s hidden app data. Local saves stay on this device and never wait for Drive.</p>
      </div>
      <div class="placeholder-panel settings-panel">
        <dl class="settings-status">
          <div>
            <dt>Drive connection</dt>
            <dd data-drive-status>${escapeHtml(statusLabel(state))}</dd>
          </div>
          <div>
            <dt>Dataset identity</dt>
            <dd data-drive-dataset>${escapeHtml(datasetLabel(state))}</dd>
          </div>
          <div>
            <dt>Sync status</dt>
            <dd data-sync-status>${escapeHtml(sync.syncStatus || "idle")}</dd>
          </div>
          <div>
            <dt>Pending uploads</dt>
            <dd data-sync-pending>${escapeHtml(String(sync.pendingCount || 0))}</dd>
          </div>
          <div>
            <dt>Open conflicts</dt>
            <dd data-sync-conflict-count>${escapeHtml(String(sync.openConflictCount || 0))}</dd>
          </div>
        </dl>
        ${
          !state.configured
            ? `<p class="settings-note" data-drive-config-missing>Google Drive is not configured. Local Learnium continues to work. Add the public client ID to enable Connect.</p>`
            : ""
        }
        ${
          state.status === "reconnect-required" || state.expired
            ? `<p class="settings-note" data-drive-reauth-note>Google requires reconnection. Local learning continues on this device.</p>`
            : ""
        }
        ${
          state.status === "authentication-failed"
            ? `<p class="settings-note" data-drive-auth-failed>Google Drive authentication failed. Local learning continues on this device.</p>`
            : ""
        }
        ${
          joinRequired
            ? `<div data-join-required>
                <p class="settings-note">This device and Drive both contain learning data. Neither side will change until you choose.</p>
                <p class="settings-note" data-join-counts>Local challenges: ${escapeHtml(
                  String(sync.localChallengeCount ?? 0),
                )}. Remote dataset: ${escapeHtml(sync.datasetId || "unknown")}.</p>
                <p class="settings-note">Download the Help JSON export before choosing if you want a local recovery copy.</p>
                <div class="challenge-form-actions">
                  <button type="button" class="button-link" data-keep-separate>Keep separate</button>
                  <button type="button" class="button-link" data-join-without-replacing>Join without replacing</button>
                </div>
              </div>`
            : ""
        }
        ${
          chooseDatasetState
            ? `<div data-choose-dataset>
                <p class="settings-note">More than one dataset identity file is present. Choose which dataset to join. The others stay unchanged.</p>
                ${(sync.pendingDatasetIds || [])
                  .map(
                    (datasetId) =>
                      `<button type="button" class="button-link" data-choose-dataset-id="${escapeHtml(
                        datasetId,
                      )}">Join ${escapeHtml(datasetId)}</button>`,
                  )
                  .join("")}
              </div>`
            : ""
        }
        <p class="settings-note">Disconnecting Drive does not delete remote Learnium files.</p>
        <div class="challenge-form-actions">
          <button type="button" class="button-link" data-drive-connect ${
            connectDisabled ? "disabled" : ""
          }>Connect</button>
          <button type="button" class="button-link" data-drive-reconnect ${
            reconnectEnabled ? "" : "disabled"
          }>Reconnect</button>
          <button type="button" class="button-link" data-drive-disconnect ${
            disconnectDisabled ? "disabled" : ""
          }>Disconnect</button>
        </div>
        <h2>Conflicts</h2>
        ${renderConflictList(conflicts)}
        ${
          openConflict
            ? `<div class="settings-conflict-detail" data-conflict-detail>
                <h3>${escapeHtml(openConflict.entityType)} ${escapeHtml(openConflict.entityId)}</h3>
                <p>Local revision ${escapeHtml(String(openConflict.localRevision ?? "—"))} · remote revision ${escapeHtml(
                  String(openConflict.remoteRevision ?? "—"),
                )}</p>
                <p>Local device ${escapeHtml(openConflict.localDeviceId || "—")} · remote device ${escapeHtml(
                  openConflict.remoteDeviceId || "—",
                )}</p>
                <h4>Local payload</h4>
                <pre data-conflict-local>${escapeHtml(
                  JSON.stringify(openConflict.localPayload ?? openConflict.localTombstone, null, 2),
                )}</pre>
                <h4>Remote payload</h4>
                <pre data-conflict-remote>${escapeHtml(
                  JSON.stringify(openConflict.remotePayload ?? openConflict.remoteTombstone, null, 2),
                )}</pre>
                <p class="settings-note">Choose one version. Both original payloads stay on the conflict record after the choice.</p>
                <div class="challenge-form-actions">
                  <button type="button" class="button-link" data-conflict-keep-local="${escapeHtml(
                    openConflict.conflictId,
                  )}">Keep local</button>
                  <button type="button" class="button-link" data-conflict-keep-remote="${escapeHtml(
                    openConflict.conflictId,
                  )}">Keep remote</button>
                  <button type="button" class="button-link" data-conflict-keep-both="${escapeHtml(
                    openConflict.conflictId,
                  )}">Keep both</button>
                </div>
              </div>`
            : ""
        }
        <p class="challenge-form-error" data-drive-error ${error ? "" : "hidden"} role="alert">${escapeHtml(
          error,
        )}</p>
        <section class="settings-diagnostic" data-drive-diagnostic>
          <h2>Google Drive Dataset Verification (Diagnostic)</h2>
          <p class="settings-note">Read-only check of the expected Drive dataset in this browser session. It lists and downloads files in memory. It does not publish, restore, join, or change local data.</p>
          <div class="challenge-form-actions">
            <button type="button" class="button-link" data-drive-diagnostic-start ${
              diagnosticRunning ? "disabled" : ""
            }>Start verification</button>
          </div>
          ${renderDiagnosticReport(getLastDriveDiagnosticReport())}
        </section>
        <section class="settings-diagnostic" data-consistency>
          <h2>Local vs Remote Dataset Consistency</h2>
          <p class="settings-note">Read-only comparison of this device’s local database with the remote logical state reconstructed from the initial snapshot and later journal and tombstone packs. It does not restore, join, or change either side.</p>
          <div class="challenge-form-actions">
            <button type="button" class="button-link" data-consistency-start ${
              consistencyRunning ? "disabled" : ""
            }>Compare local and remote</button>
            <button type="button" class="button-link" data-consistency-export ${
              getLastConsistencyReport() ? "" : "disabled"
            }>Export sanitised report</button>
          </div>
          ${renderConsistencyReport(getLastConsistencyReport())}
        </section>
      </div>
    </section>
  `;
}

async function loadSettingsModel(conflictId = null) {
  const state = getDriveConnectionState();
  let sync = getSyncEngineState();
  let conflicts = [];
  let openConflict = null;
  try {
    sync = await refreshSyncEngineState();
    conflicts = await listOpenConflicts();
    if (conflictId) openConflict = await getConflict(conflictId);
  } catch {
    conflicts = [];
  }
  return { state, sync, conflicts, openConflict };
}

async function paintSettings(root, conflictId = null) {
  const model = await loadSettingsModel(conflictId);
  renderSettingsMarkup(root, model.state, model.sync, model.conflicts, model.openConflict);
  bindSettingsActions(root);
}

async function runDriveAction(root, action) {
  try {
    await action();
  } catch (error) {
    const model = await loadSettingsModel();
    renderSettingsMarkup(
      root,
      {
        ...model.state,
        driveError: { message: driveConnectionErrorMessage(error) },
      },
      model.sync,
      model.conflicts,
      model.openConflict,
    );
    bindSettingsActions(root);
    return;
  }
  await paintSettings(root);
}

function bindSettingsActions(root) {
  root.querySelector("[data-drive-connect]")?.addEventListener("click", () => {
    runDriveAction(root, connectDrive);
  });
  root.querySelector("[data-drive-reconnect]")?.addEventListener("click", () => {
    runDriveAction(root, reconnectDrive);
  });
  root.querySelector("[data-drive-disconnect]")?.addEventListener("click", () => {
    runDriveAction(root, disconnectDrive);
  });
  root.querySelector("[data-keep-separate]")?.addEventListener("click", () => {
    runDriveAction(root, keepDatasetsSeparate);
  });
  root.querySelector("[data-join-without-replacing]")?.addEventListener("click", () => {
    runDriveAction(root, joinWithoutReplacing);
  });
  root.querySelectorAll("[data-choose-dataset-id]").forEach((button) => {
    button.addEventListener("click", () => {
      runDriveAction(root, () => chooseDataset(button.getAttribute("data-choose-dataset-id")));
    });
  });
  root.querySelectorAll("[data-conflict-open]").forEach((button) => {
    button.addEventListener("click", () => {
      paintSettings(root, button.getAttribute("data-conflict-open"));
    });
  });
  root.querySelector("[data-conflict-keep-local]")?.addEventListener("click", (event) => {
    runDriveAction(root, () =>
      resolveConflict(event.currentTarget.getAttribute("data-conflict-keep-local"), "kept-local"),
    );
  });
  root.querySelector("[data-conflict-keep-remote]")?.addEventListener("click", (event) => {
    runDriveAction(root, () =>
      resolveConflict(event.currentTarget.getAttribute("data-conflict-keep-remote"), "kept-remote"),
    );
  });
  root.querySelector("[data-conflict-keep-both]")?.addEventListener("click", (event) => {
    runDriveAction(root, () =>
      resolveConflict(event.currentTarget.getAttribute("data-conflict-keep-both"), "kept-both"),
    );
  });
  root.querySelector("[data-drive-diagnostic-start]")?.addEventListener("click", () => {
    runDiagnostic(root);
  });
  root.querySelector("[data-consistency-start]")?.addEventListener("click", () => {
    runConsistency(root);
  });
  root.querySelector("[data-consistency-export]")?.addEventListener("click", () => {
    downloadConsistencyReport();
  });
}

async function runConsistency(root) {
  if (consistencyRunning) return;
  consistencyRunning = true;
  await paintSettings(root);
  try {
    await runDatasetConsistencyComparison();
  } finally {
    consistencyRunning = false;
    if (root.isConnected) {
      await paintSettings(root);
    }
  }
}

function downloadConsistencyReport() {
  const payload = exportConsistencyReport();
  if (!payload) return;
  const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "learnium-consistency-report.json";
  link.click();
  URL.revokeObjectURL(url);
}

async function runDiagnostic(root) {
  if (diagnosticRunning) return;
  diagnosticRunning = true;
  await paintSettings(root);
  try {
    await runDriveDatasetDiagnostic();
  } finally {
    diagnosticRunning = false;
    if (root.isConnected) {
      await paintSettings(root);
    }
  }
}

export function renderSettings(root) {
  paintSettings(root);

  const state = getDriveConnectionState();
  if (state.configured && !state.connected && !state.reauthorising) {
    prepareDriveConnection().then(() => {
      if (!root.isConnected) return;
      paintSettings(root);
    });
  }
}
