import { showPlatformWorkspace } from "./app-shell.js";
import { setActiveNav } from "../platform/navigation/platform-nav.js";
import { renderDashboard } from "../platform/dashboard/dashboard.view.js";
import { renderChallenges } from "../platform/challenges/challenges.view.js";
import { renderModulesPage } from "../platform/modules-page/modules.view.js";
import { renderSettings } from "../platform/settings/settings.view.js";
import { renderAbout } from "../platform/about/about.view.js";
import { renderHelp } from "../platform/help/help.view.js";
import { renderChallengePlaceholder } from "../platform/placeholders/challenge-placeholder.view.js";
import { renderNotFound } from "../platform/placeholders/not-found.view.js";

const routes = [
  { name: "dashboard", pattern: /^\/$/, render: renderDashboard },
  { name: "challenges", pattern: /^\/challenges\/?$/, render: renderChallenges },
  { name: "modules", pattern: /^\/modules\/?$/, render: renderModulesPage },
  { name: "settings", pattern: /^\/settings\/?$/, render: renderSettings },
  { name: "about", pattern: /^\/about\/?$/, render: renderAbout },
  { name: "help", pattern: /^\/help\/?$/, render: renderHelp },
  {
    name: "challenge",
    pattern: /^\/challenge\/([^/]+)\/?$/,
    render: (root, match) => renderChallengePlaceholder(root, match[1]),
  },
];

export function readHashPath(hash = window.location.hash) {
  const raw = String(hash || "").replace(/^#/, "");
  if (!raw || raw === "/") return "/";
  return raw.startsWith("/") ? raw : `/${raw}`;
}

export function matchRoute(path) {
  for (const route of routes) {
    const match = path.match(route.pattern);
    if (match) return { route, match };
  }
  return null;
}

export function renderCurrentRoute() {
  const platformRoot = document.querySelector("#platform-root");
  showPlatformWorkspace();

  const path = readHashPath();
  const matched = matchRoute(path);

  if (!matched) {
    setActiveNav(null);
    renderNotFound(platformRoot);
    platformRoot.focus({ preventScroll: true });
    return;
  }

  setActiveNav(matched.route.name === "challenge" ? "challenges" : matched.route.name);
  matched.route.render(platformRoot, matched.match);
  platformRoot.focus({ preventScroll: true });
}

export function startRouter() {
  if (!window.location.hash) {
    window.location.hash = "#/";
  }

  window.addEventListener("hashchange", renderCurrentRoute);
  renderCurrentRoute();
}
