import { listChallenges } from "../../core/database/challenge-repository.js";
import { lookupModule } from "../../core/modules/module-catalogue.js";
import { isModuleAvailable } from "../../core/modules/module-registry.js";
import { escapeHtml } from "../../shared/utils/escape-html.js";

const CREATE_HREF = "#/challenges/new";

let renderGeneration = 0;

function currentHashPath() {
  const raw = String(window.location.hash || "").replace(/^#/, "");
  if (!raw || raw === "/") return "/";
  return raw.startsWith("/") ? raw : `/${raw}`;
}

function isChallengesListPath() {
  return /^\/challenges\/?$/.test(currentHashPath());
}

function challengeHref(challengeId) {
  return `#/challenge/${encodeURIComponent(String(challengeId ?? ""))}`;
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
      unavailable: !isModuleAvailable(systemId),
    };
  }

  return {
    name: systemId == null ? "" : String(systemId),
    unavailable: true,
  };
}

function renderCreateLink(className) {
  return `<a class="${className}" href="${CREATE_HREF}">Create Challenge</a>`;
}

function renderPage({ lede, body }) {
  return `
    <section class="platform-page">
      <div class="page-heading challenge-list-heading">
        <div>
          <div class="eyebrow">Learnium</div>
          <h1>Challenges</h1>
          <p class="page-lede">${escapeHtml(lede)}</p>
        </div>
        ${renderCreateLink("button-link")}
      </div>
      ${body}
    </section>
  `;
}

function renderLoading() {
  return renderPage({
    lede: "Open a saved challenge or create a new one.",
    body: `
      <div class="placeholder-panel" role="status">
        <p>Loading challenges…</p>
      </div>
    `,
  });
}

function renderError(message) {
  return renderPage({
    lede: "Open a saved challenge or create a new one.",
    body: `
      <div class="placeholder-panel challenge-list-error" role="alert">
        <p>${escapeHtml(message)}</p>
      </div>
    `,
  });
}

function renderEmpty() {
  return renderPage({
    lede: "Open a saved challenge or create a new one.",
    body: `
      <div class="placeholder-panel challenge-empty" role="status">
        <p>No challenges yet.</p>
        <p>${renderCreateLink("text-link")}</p>
      </div>
    `,
  });
}

function renderChallengeItem(challenge) {
  const module = modulePresentation(challenge.systemId);
  const status = statusLabel(challenge.status);
  const moduleMarkup = module.unavailable
    ? `<span class="challenge-module">${escapeHtml(module.name)}</span>
       <span class="challenge-unavailable">Unavailable module</span>`
    : `<span class="challenge-module">${escapeHtml(module.name)}</span>`;

  return `
    <li class="challenge-item">
      <a class="challenge-link" href="${escapeHtml(challengeHref(challenge.challengeId))}">
        <span class="challenge-title">${escapeHtml(challenge.title)}</span>
        <span class="challenge-meta">
          ${moduleMarkup}
          <span class="challenge-status">${escapeHtml(status)}</span>
        </span>
      </a>
    </li>
  `;
}

function renderList(challenges) {
  return renderPage({
    lede: "Open a saved challenge or create a new one.",
    body: `
      <ul class="challenge-list">
        ${challenges.map(renderChallengeItem).join("")}
      </ul>
    `,
  });
}

function canRender(root, generation) {
  return generation === renderGeneration && isChallengesListPath() && root.isConnected;
}

export function renderChallenges(root) {
  const generation = ++renderGeneration;
  root.innerHTML = renderLoading();

  listChallenges()
    .then((challenges) => {
      if (!canRender(root, generation)) return;
      root.innerHTML = challenges.length ? renderList(challenges) : renderEmpty();
    })
    .catch((error) => {
      if (!canRender(root, generation)) return;
      const message =
        error instanceof Error && error.message
          ? error.message
          : "Learnium could not load challenges.";
      root.innerHTML = renderError(message);
    });
}
