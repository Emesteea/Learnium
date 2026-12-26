import { createChallenge } from "../../core/database/challenge-repository.js";
import {
  isRegisteredAvailableModule,
  listRegisteredAvailableModules,
} from "../../core/modules/available-modules.js";
import { escapeHtml } from "../../shared/utils/escape-html.js";

const LIST_HREF = "#/challenges";
const TITLE_REQUIRED_MESSAGE = "Title is required.";
const MODULE_REQUIRED_MESSAGE = "Choose a registered module.";
const STORAGE_ERROR_FALLBACK = "Learnium could not create the challenge.";

let renderGeneration = 0;

function currentHashPath() {
  const raw = String(window.location.hash || "").replace(/^#/, "");
  if (!raw || raw === "/") return "/";
  return raw.startsWith("/") ? raw : `/${raw}`;
}

function isCreatePath() {
  return /^\/challenges\/new\/?$/.test(currentHashPath());
}

function challengeHref(challengeId) {
  return `#/challenge/${encodeURIComponent(String(challengeId ?? ""))}`;
}

function readFormValues(form) {
  return {
    title: String(form.elements.title?.value ?? ""),
    systemId: String(form.elements.systemId?.value ?? ""),
    description: String(form.elements.description?.value ?? ""),
  };
}

function validateForm(values) {
  const errors = {};
  if (!values.title.trim()) {
    errors.title = TITLE_REQUIRED_MESSAGE;
  }
  if (!isRegisteredAvailableModule(values.systemId)) {
    errors.systemId = MODULE_REQUIRED_MESSAGE;
  }
  return errors;
}

function moduleOptionsMarkup() {
  return listRegisteredAvailableModules()
    .map(
      (entry) =>
        `<option value="${escapeHtml(entry.systemId)}">${escapeHtml(entry.name)}</option>`,
    )
    .join("");
}

function renderForm() {
  return `
    <section class="platform-page">
      <div class="page-heading">
        <div class="eyebrow">Learnium</div>
        <h1>Create challenge</h1>
        <p class="page-lede">Enter a title and choose a registered module.</p>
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
            aria-describedby="challenge-title-error"
          />
          <p id="challenge-title-error" class="challenge-field-error" data-error-for="title" hidden></p>
        </div>
        <div class="challenge-field">
          <label for="challenge-module">Module</label>
          <select
            id="challenge-module"
            name="systemId"
            required
            aria-describedby="challenge-module-error"
          >
            <option value="">Select a module</option>
            ${moduleOptionsMarkup()}
          </select>
          <p id="challenge-module-error" class="challenge-field-error" data-error-for="systemId" hidden></p>
        </div>
        <div class="challenge-field">
          <label for="challenge-description">Description <span class="challenge-optional">(optional)</span></label>
          <textarea
            id="challenge-description"
            name="description"
            rows="4"
          ></textarea>
        </div>
        <div class="challenge-form-actions">
          <button class="button-link" type="submit">Create Challenge</button>
          <a class="text-link" href="${LIST_HREF}">Cancel</a>
        </div>
      </form>
    </section>
  `;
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
  setFieldError(form, "systemId", errors.systemId || "");
  setFormError(form, "");
}

function canUpdate(root, generation) {
  return generation === renderGeneration && isCreatePath() && root.isConnected;
}

function bindForm(root, generation) {
  const form = root.querySelector(".challenge-form");
  if (!form) return;

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!canUpdate(root, generation) || form.dataset.submitting === "true") return;

    const values = readFormValues(form);
    const errors = validateForm(values);
    if (errors.title || errors.systemId) {
      showValidation(form, errors);
      const firstInvalid = errors.title ? form.elements.title : form.elements.systemId;
      firstInvalid?.focus();
      return;
    }

    showValidation(form, {});
    form.dataset.submitting = "true";
    const submitButton = form.querySelector('[type="submit"]');
    if (submitButton) submitButton.disabled = true;

    const payload = {
      title: values.title,
      systemId: values.systemId,
    };
    if (values.description.trim()) {
      payload.description = values.description;
    }

    createChallenge(payload)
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

export function renderChallengeCreate(root) {
  const generation = ++renderGeneration;
  root.innerHTML = renderForm();
  bindForm(root, generation);
}
