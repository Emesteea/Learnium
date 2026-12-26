import {
  getChallenge,
  updateChallenge,
} from "../../core/database/challenge-repository.js";
import { lookupModule } from "../../core/modules/module-catalogue.js";
import { isModuleAvailable } from "../../core/modules/module-registry.js";
import { escapeHtml } from "../../shared/utils/escape-html.js";
import { renderChallengeNotFound } from "./challenge-not-found.view.js";

const TITLE_REQUIRED_MESSAGE = "Title is required.";
const LOAD_ERROR_FALLBACK = "Learnium could not load the challenge.";
const STORAGE_ERROR_FALLBACK = "Learnium could not save the challenge.";

let renderGeneration = 0;

function currentHashPath() {
  const raw = String(window.location.hash || "").replace(/^#/, "");
  if (!raw || raw === "/") return "/";
  return raw.startsWith("/") ? raw : `/${raw}`;
}

function isEditPath() {
  return /^\/challenge\/[^/]+\/edit\/?$/.test(currentHashPath());
}

function challengeHref(challengeId) {
  return `#/challenge/${encodeURIComponent(String(challengeId ?? ""))}`;
}

function modulePresentation(systemId) {
  const lookup = lookupModule(systemId);
  if (lookup.recognised) {
    return {
      name: lookup.name,
      unavailable: !isModuleAvailable(systemId),
    };
  }

  return {
    name: systemId == null ? "" : String(systemId),
    unavailable: true,
  };
}

function renderLoading() {
  return `
    <section class="platform-page">
      <div class="page-heading">
        <div class="eyebrow">Learnium</div>
        <h1>Edit challenge</h1>
        <p class="page-lede">Loading challenge…</p>
      </div>
      <div class="placeholder-panel" role="status">
        <p>Loading challenge…</p>
      </div>
    </section>
  `;
}

function renderError(message, challengeId) {
  return `
    <section class="platform-page">
      <div class="page-heading">
        <div class="eyebrow">Learnium</div>
        <h1>Edit challenge</h1>
      </div>
      <div class="placeholder-panel challenge-list-error" role="alert">
        <p>${escapeHtml(message)}</p>
      </div>
      <p class="challenge-workspace-return">
        <a class="text-link" href="${escapeHtml(challengeHref(challengeId))}">Return to challenge</a>
      </p>
    </section>
  `;
}

function moduleMarkup(systemId) {
  const module = modulePresentation(systemId);
  if (module.unavailable) {
    return `
      <span class="challenge-module">${escapeHtml(module.name)}</span>
      <span class="challenge-unavailable">Unavailable module</span>
    `;
  }

  return `<span class="challenge-module">${escapeHtml(module.name)}</span>`;
}

function renderForm(challenge) {
  const description = challenge.description == null ? "" : String(challenge.description);

  return `
    <section class="platform-page">
      <div class="page-heading">
        <div class="eyebrow">Learnium</div>
        <h1>Edit challenge</h1>
        <p class="page-lede">Update the title and description. The assigned module stays locked.</p>
      </div>
      <form class="challenge-form placeholder-panel" novalidate>
        <div class="challenge-form-error" data-form-error hidden role="alert"></div>
        <div class="challenge-field">
          <label for="challenge-title">Title</label>
          <input
            id="challenge-title"
            name="title"
            type="text"
            autocomplete="off"
            required
            value="${escapeHtml(challenge.title)}"
            aria-describedby="challenge-title-error"
          />
          <p id="challenge-title-error" class="challenge-field-error" data-error-for="title" hidden></p>
        </div>
        <div class="challenge-field">
          <p class="challenge-readonly-label" id="challenge-module-label">Assigned module</p>
          <div
            class="challenge-readonly-module"
            id="challenge-module"
            aria-labelledby="challenge-module-label"
          >
            ${moduleMarkup(challenge.systemId)}
          </div>
          <p class="challenge-readonly-note">The module cannot be changed after create.</p>
        </div>
        <div class="challenge-field">
          <label for="challenge-description">Description <span class="challenge-optional">(optional)</span></label>
          <textarea
            id="challenge-description"
            name="description"
            rows="4"
          >${escapeHtml(description)}</textarea>
        </div>
        <div class="challenge-form-actions">
          <button class="button-link" type="submit">Save Challenge</button>
          <a class="text-link" href="${escapeHtml(challengeHref(challenge.challengeId))}">Cancel</a>
        </div>
      </form>
    </section>
  `;
}

function readFormValues(form) {
  return {
    title: String(form.elements.title?.value ?? ""),
    description: String(form.elements.description?.value ?? ""),
  };
}

function validateForm(values) {
  const errors = {};
  if (!values.title.trim()) {
    errors.title = TITLE_REQUIRED_MESSAGE;
  }
  return errors;
}

function setFieldError(form, fieldName, message) {
  const field = form.elements[fieldName];
  const errorNode = form.querySelector(`[data-error-for="${fieldName}"]`);
  if (field) {
    if (message) field.setAttribute("aria-invalid", "true");
    else field.removeAttribute("aria-invalid");
  }
  if (!errorNode) return;
  if (message) {
    errorNode.hidden = false;
    errorNode.textContent = message;
  } else {
    errorNode.hidden = true;
    errorNode.textContent = "";
  }
}

function setFormError(form, message) {
  const errorNode = form.querySelector("[data-form-error]");
  if (!errorNode) return;
  if (message) {
    errorNode.hidden = false;
    errorNode.textContent = message;
  } else {
    errorNode.hidden = true;
    errorNode.textContent = "";
  }
}

function showValidation(form, errors) {
  setFieldError(form, "title", errors.title || "");
  setFormError(form, "");
}

function canUpdate(root, generation) {
  return generation === renderGeneration && isEditPath() && root.isConnected;
}

function bindForm(root, generation, challenge) {
  const form = root.querySelector(".challenge-form");
  if (!form) return;

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!canUpdate(root, generation) || form.dataset.submitting === "true") {
      return;
    }

    const values = readFormValues(form);
    const errors = validateForm(values);
    if (errors.title) {
      showValidation(form, errors);
      form.elements.title?.focus();
      return;
    }

    showValidation(form, {});
    form.dataset.submitting = "true";
    const submitButton = form.querySelector('[type="submit"]');
    if (submitButton) submitButton.disabled = true;

    updateChallenge(challenge.challengeId, {
      title: values.title,
      description: values.description,
      revision: challenge.revision,
    })
      .then((record) => {
        if (!canUpdate(root, generation)) return;
        window.location.hash = challengeHref(record.challengeId);
      })
      .catch((error) => {
        if (!canUpdate(root, generation)) return;
        form.dataset.submitting = "false";
        if (submitButton) submitButton.disabled = false;
        const message =
          error instanceof Error && error.message
            ? error.message
            : STORAGE_ERROR_FALLBACK;
        setFormError(form, message);
      });
  });
}

export function renderChallengeEdit(root, challengeId) {
  const generation = ++renderGeneration;
  root.innerHTML = renderLoading();

  getChallenge(challengeId)
    .then((challenge) => {
      if (!canUpdate(root, generation)) return;
      if (!challenge) {
        renderChallengeNotFound(root);
        return;
      }
      root.innerHTML = renderForm(challenge);
      bindForm(root, generation, challenge);
    })
    .catch((error) => {
      if (!canUpdate(root, generation)) return;
      const message =
        error instanceof Error && error.message
          ? error.message
          : LOAD_ERROR_FALLBACK;
      root.innerHTML = renderError(message, challengeId);
    });
}
