import {
  deleteChallenge,
  getChallenge,
  setChallengeStatus,
} from "../../core/database/challenge-repository.js";
import { lookupModule } from "../../core/modules/module-catalogue.js";
import { escapeHtml } from "../../shared/utils/escape-html.js";
import { renderChallengeNotFound } from "./challenge-not-found.view.js";

const LIST_HREF = "#/challenges";
const MODULE_UNAVAILABLE_MESSAGE =
  "The specialised module workspace is not available yet.";
const LOAD_ERROR_FALLBACK = "Learnium could not load the challenge.";
const STATUS_ERROR_FALLBACK = "Learnium could not update the challenge status.";
const DELETE_ERROR_FALLBACK = "Learnium could not delete the challenge.";

let renderGeneration = 0;
let modalCleanup = null;

function currentHashPath() {
  const raw = String(window.location.hash || "").replace(/^#/, "");
  if (!raw || raw === "/") return "/";
  return raw.startsWith("/") ? raw : `/${raw}`;
}

function isWorkspacePath() {
  return /^\/challenge\/[^/]+\/?$/.test(currentHashPath());
}

function challengeHref(challengeId) {
  return `#/challenge/${encodeURIComponent(String(challengeId ?? ""))}`;
}

function editHref(challengeId) {
  return `${challengeHref(challengeId)}/edit`;
}

function statusLabel(status) {
  if (status === "completed") return "Completed";
  if (status === "active") return "Active";
  return String(status ?? "");
}

function modulePresentation(systemId) {
  const lookup = lookupModule(systemId);
  if (lookup.recognised) {
    return {
      name: lookup.name,
      unavailable: false,
    };
  }

  return {
    name: systemId == null ? "" : String(systemId),
    unavailable: true,
  };
}

function hasDescription(challenge) {
  return String(challenge?.description ?? "").trim() !== "";
}

function modalRoot() {
  return document.querySelector("#modal-root");
}

function closeDeleteModal() {
  if (typeof modalCleanup === "function") {
    modalCleanup();
    modalCleanup = null;
  }
  const root = modalRoot();
  if (root) root.replaceChildren();
}

function renderPage({ title, lede, body }) {
  return `
    <section class="platform-page">
      <div class="page-heading">
        <div class="eyebrow">Learnium</div>
        <h1>${escapeHtml(title)}</h1>
        ${lede ? `<p class="page-lede">${escapeHtml(lede)}</p>` : ""}
      </div>
      ${body}
    </section>
  `;
}

function renderLoading() {
  return renderPage({
    title: "Challenge workspace",
    lede: "Loading challenge…",
    body: `
      <div class="placeholder-panel" role="status">
        <p>Loading challenge…</p>
      </div>
    `,
  });
}

function renderError(message) {
  return renderPage({
    title: "Challenge workspace",
    body: `
      <div class="placeholder-panel challenge-list-error" role="alert">
        <p>${escapeHtml(message)}</p>
      </div>
      <p class="challenge-workspace-return">
        <a class="text-link" href="${LIST_HREF}">Return to Challenges</a>
      </p>
    `,
  });
}

function renderWorkspace(challenge) {
  const module = modulePresentation(challenge.systemId);
  const status = statusLabel(challenge.status);
  const isCompleted = challenge.status === "completed";
  const moduleMarkup = module.unavailable
    ? `<span class="challenge-module">${escapeHtml(module.name)}</span>
       <span class="challenge-unavailable">Unavailable module</span>`
    : `<span class="challenge-module">${escapeHtml(module.name)}</span>`;
  const descriptionMarkup = hasDescription(challenge)
    ? `<div class="challenge-workspace-description">
         <h2>Description</h2>
         <p>${escapeHtml(challenge.description)}</p>
       </div>`
    : "";

  return `
    <section class="platform-page">
      <div class="page-heading challenge-workspace-heading">
        <div>
          <div class="eyebrow">Learnium</div>
          <h1>${escapeHtml(challenge.title)}</h1>
          <p class="page-lede">Manage this challenge. Learning activity stays in the assigned module.</p>
        </div>
        <div class="challenge-workspace-meta">
          ${moduleMarkup}
          <span class="challenge-status">${escapeHtml(status)}</span>
        </div>
      </div>
      <div class="placeholder-panel challenge-workspace-panel">
        <div class="challenge-workspace-error" data-workspace-error hidden role="alert"></div>
        <dl class="challenge-workspace-details">
          <div>
            <dt>Assigned module</dt>
            <dd>${moduleMarkup}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>${escapeHtml(status)}</dd>
          </div>
        </dl>
        ${descriptionMarkup}
        <p class="challenge-module-unavailable" role="status">${escapeHtml(MODULE_UNAVAILABLE_MESSAGE)}</p>
        <div class="challenge-workspace-actions">
          <a class="button-link" href="${escapeHtml(editHref(challenge.challengeId))}">Edit</a>
          <button class="button-link" type="button" data-action="toggle-status">
            ${isCompleted ? "Reopen" : "Complete"}
          </button>
          <button class="button-secondary" type="button" data-action="delete">Delete</button>
          <a class="text-link" href="${LIST_HREF}">Return to Challenges</a>
        </div>
      </div>
    </section>
  `;
}

function setWorkspaceError(root, message) {
  const errorNode = root.querySelector("[data-workspace-error]");
  if (!errorNode) return;
  if (message) {
    errorNode.hidden = false;
    errorNode.textContent = message;
  } else {
    errorNode.hidden = true;
    errorNode.textContent = "";
  }
}

function canUpdate(root, generation) {
  return generation === renderGeneration && isWorkspacePath() && root.isConnected;
}

function bindWorkspace(root, generation, challenge) {
  const statusButton = root.querySelector('[data-action="toggle-status"]');
  const deleteButton = root.querySelector('[data-action="delete"]');

  statusButton?.addEventListener("click", () => {
    if (!canUpdate(root, generation)) return;
    if (statusButton.disabled) return;

    const nextStatus = challenge.status === "completed" ? "active" : "completed";
    statusButton.disabled = true;
    setWorkspaceError(root, "");

    setChallengeStatus(challenge.challengeId, nextStatus)
      .then((updated) => {
        if (!canUpdate(root, generation)) return;
        root.innerHTML = renderWorkspace(updated);
        bindWorkspace(root, generation, updated);
      })
      .catch((error) => {
        if (!canUpdate(root, generation)) return;
        statusButton.disabled = false;
        const message =
          error instanceof Error && error.message
            ? error.message
            : STATUS_ERROR_FALLBACK;
        setWorkspaceError(root, message);
      });
  });

  deleteButton?.addEventListener("click", () => {
    if (!canUpdate(root, generation)) return;
    openDeleteModal(root, generation, challenge);
  });
}

function openDeleteModal(root, generation, challenge) {
  const host = modalRoot();
  if (!host) return;

  closeDeleteModal();

  host.innerHTML = `
    <div class="modal-backdrop" data-modal-backdrop>
      <div
        class="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-challenge-title"
        aria-describedby="delete-challenge-copy"
      >
        <h2 id="delete-challenge-title">Delete challenge</h2>
        <p id="delete-challenge-copy">
          Delete <strong>${escapeHtml(challenge.title)}</strong>? This permanently removes that challenge.
        </p>
        <div class="challenge-form-error" data-delete-error hidden role="alert"></div>
        <div class="challenge-form-actions">
          <button class="button-danger" type="button" data-action="confirm-delete">Delete challenge</button>
          <button class="button-secondary" type="button" data-action="cancel-delete">Cancel</button>
        </div>
      </div>
    </div>
  `;

  const dialog = host.querySelector(".modal-dialog");
  const cancelButton = host.querySelector('[data-action="cancel-delete"]');
  const confirmButton = host.querySelector('[data-action="confirm-delete"]');
  const errorNode = host.querySelector("[data-delete-error]");
  const previouslyFocused = document.activeElement;

  const onKeyDown = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeDeleteModal();
      deleteButtonFocus(root);
    }
  };

  const onHashChange = () => {
    closeDeleteModal();
  };

  modalCleanup = () => {
    document.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("hashchange", onHashChange);
    if (previouslyFocused && typeof previouslyFocused.focus === "function") {
      previouslyFocused.focus();
    }
  };

  document.addEventListener("keydown", onKeyDown);
  window.addEventListener("hashchange", onHashChange);
  cancelButton?.focus();

  cancelButton?.addEventListener("click", () => {
    closeDeleteModal();
  });

  host.querySelector("[data-modal-backdrop]")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) {
      closeDeleteModal();
    }
  });

  confirmButton?.addEventListener("click", () => {
    if (!canUpdate(root, generation)) return;
    if (confirmButton.disabled) return;

    confirmButton.disabled = true;
    if (cancelButton) cancelButton.disabled = true;
    if (errorNode) {
      errorNode.hidden = true;
      errorNode.textContent = "";
    }

    deleteChallenge(challenge.challengeId)
      .then(() => {
        closeDeleteModal();
        window.location.hash = LIST_HREF;
      })
      .catch((error) => {
        if (!canUpdate(root, generation)) {
          closeDeleteModal();
          return;
        }
        confirmButton.disabled = false;
        if (cancelButton) cancelButton.disabled = false;
        const message =
          error instanceof Error && error.message
            ? error.message
            : DELETE_ERROR_FALLBACK;
        if (errorNode) {
          errorNode.hidden = false;
          errorNode.textContent = message;
        }
      });
  });

  dialog?.setAttribute("tabindex", "-1");
}

function deleteButtonFocus(root) {
  root.querySelector('[data-action="delete"]')?.focus();
}

export function renderChallengeWorkspace(root, challengeId) {
  const generation = ++renderGeneration;
  closeDeleteModal();
  root.innerHTML = renderLoading();

  getChallenge(challengeId)
    .then((challenge) => {
      if (!canUpdate(root, generation)) return;
      if (!challenge) {
        renderChallengeNotFound(root);
        return;
      }
      root.innerHTML = renderWorkspace(challenge);
      bindWorkspace(root, generation, challenge);
    })
    .catch((error) => {
      if (!canUpdate(root, generation)) return;
      const message =
        error instanceof Error && error.message
          ? error.message
          : LOAD_ERROR_FALLBACK;
      root.innerHTML = renderError(message);
    });
}
