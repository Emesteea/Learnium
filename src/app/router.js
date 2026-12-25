import { showPlatformWorkspace } from "./app-shell.js";
import { getModuleRuntime } from "../core/modules/module-runtime.js";
import { setActiveNav } from "../platform/navigation/platform-nav.js";
import { renderDashboard } from "../platform/dashboard/dashboard.view.js";
import { renderChallenges } from "../platform/challenges/challenges.view.js";
import { renderModulesPage } from "../platform/modules-page/modules.view.js";
import { renderModulePreviewer } from "../platform/previewer/previewer.view.js";
import { renderSettings } from "../platform/settings/settings.view.js";
import { renderAbout } from "../platform/about/about.view.js";
import { renderHelp } from "../platform/help/help.view.js";
import { renderChallengeCreate } from "../platform/challenges/challenge-create.view.js";
import { renderChallengeWorkspace } from "../platform/challenges/challenge-workspace.view.js";
import { renderChallengeEdit } from "../platform/challenges/challenge-edit.view.js";
import { renderNotFound } from "../platform/placeholders/not-found.view.js";

const CHALLENGE_NAV_ROUTES = new Set([
  "challenges",
  "challenge-create",
  "challenge",
  "challenge-edit",
]);

const routes = [
  { name: "dashboard", pattern: /^\/$/, render: renderDashboard },
  {
    name: "challenge-create",
    pattern: /^\/challenges\/new\/?$/,
    render: renderChallengeCreate,
  },
  { name: "challenges", pattern: /^\/challenges\/?$/, render: renderChallenges },
  { name: "modules", pattern: /^\/modules\/?$/, render: renderModulesPage },
  { name: "previewer", pattern: /^\/previewer\/?$/, render: renderModulePreviewer },
  { name: "settings", pattern: /^\/settings\/?$/, render: renderSettings },
  { name: "about", pattern: /^\/about\/?$/, render: renderAbout },
  { name: "help", pattern: /^\/help\/?$/, render: renderHelp },
  {
    name: "challenge-edit",
    pattern: /^\/challenge\/([^/]+)\/edit\/?$/,
    render: (root, match) => {
      const challengeId = parseChallengeId(match[1]);
      if (!challengeId) {
        renderNotFound(root);
        return;
      }
      renderChallengeEdit(root, challengeId);
    },
  },
  {
    name: "challenge",
    pattern: /^\/challenge\/([^/]+)\/?$/,
    render: (root, match) => {
      const challengeId = parseChallengeId(match[1]);
      if (!challengeId) {
        renderNotFound(root);
        return;
      }
      renderChallengeWorkspace(root, challengeId);
    },
  },
];

export function readHashPath(hash = window.location.hash) {
  const raw = String(hash || "").replace(/^#/, "");
  if (!raw || raw === "/") return "/";
  return raw.startsWith("/") ? raw : `/${raw}`;
}

export function parseChallengeId(rawId) {
  if (rawId == null || rawId === "") return null;

  try {
    const decoded = decodeURIComponent(String(rawId));
    return decoded === "" ? null : decoded;
  } catch {
    return String(rawId);
  }
}

export function matchRoute(path) {
  for (const route of routes) {
    const match = path.match(route.pattern);
    if (match) return { route, match };
  }
  return null;
}

export function activeNavForRoute(routeName) {
  if (!routeName) return null;
  if (CHALLENGE_NAV_ROUTES.has(routeName)) return "challenges";
  if (routeName === "previewer") return "modules";
  return routeName;
}

function clearModalRoot() {
  document.querySelector("#modal-root")?.replaceChildren();
}

let routeGeneration = 0;

export async function renderCurrentRoute() {
  const generation = ++routeGeneration;
  const platformRoot = document.querySelector("#platform-root");

  await getModuleRuntime().unmount();
  if (generation !== routeGeneration) return;

  showPlatformWorkspace();
  clearModalRoot();

  const path = readHashPath();
  const matched = matchRoute(path);

  if (!matched) {
    setActiveNav(null);
    renderNotFound(platformRoot);
    platformRoot.focus({ preventScroll: true });
    return;
  }

  setActiveNav(activeNavForRoute(matched.route.name));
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
