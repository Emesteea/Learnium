import {
  connectDrive,
  disconnectDrive,
  driveConnectionErrorMessage,
  getDriveConnectionState,
  prepareDriveConnection,
  reconnectDrive,
} from "../../core/drive/drive-connection.js";
import { escapeHtml } from "../../shared/utils/escape-html.js";

function statusLabel(state) {
  if (!state.configured) return "Configuration missing";
  if (state.connecting) return "Connecting";
  if (state.connected) return "Connected";
  if (state.expired) return "Authorisation expired";
  if (state.status === "error") return "Drive error";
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

function renderSettingsMarkup(root, state) {
  const error = errorText(state);
  const connectDisabled = !state.configured || state.connecting || state.connected;
  const reconnectEnabled =
    state.configured &&
    !state.connecting &&
    (!state.connected || state.expired || state.status === "error");
  const disconnectDisabled = !state.connected || state.connecting;

  root.innerHTML = `
    <section class="platform-page">
      <div class="page-heading">
        <div class="eyebrow">Learnium</div>
        <h1>Settings</h1>
        <p class="page-lede">Connect Google Drive to inspect Learnium’s hidden app data folder. Local learning data stays on this device. Drive sync is not available yet.</p>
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
        </dl>
        ${
          !state.configured
            ? `<p class="settings-note" data-drive-config-missing>Google Drive is not configured. Local Learnium continues to work. Add the public client ID to enable Connect.</p>`
            : ""
        }
        <p class="settings-note">Connecting Drive does not upload, download, or change learning data.</p>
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
        <p class="challenge-form-error" data-drive-error ${error ? "" : "hidden"} role="alert">${escapeHtml(
          error,
        )}</p>
      </div>
    </section>
  `;
}

async function runDriveAction(root, action) {
  try {
    await action();
  } catch (error) {
    const state = getDriveConnectionState();
    renderSettingsMarkup(root, {
      ...state,
      driveError: {
        message: driveConnectionErrorMessage(error),
      },
    });
    bindSettingsActions(root);
    return;
  }
  renderSettings(root);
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
}

export function renderSettings(root) {
  const state = getDriveConnectionState();
  renderSettingsMarkup(root, state);
  bindSettingsActions(root);

  if (state.configured) {
    prepareDriveConnection().then(() => {
      if (!root.isConnected) return;
      const next = getDriveConnectionState();
      renderSettingsMarkup(root, next);
      bindSettingsActions(root);
    });
  }
}
