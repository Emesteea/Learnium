import { renderUnderConstruction } from "../placeholders/under-construction.view.js";

export function renderModulesPage(root) {
  renderUnderConstruction(root, {
    eyebrow: "Learnium",
    title: "Modules",
    lede: "Installed learning modules will appear here.",
  });
}
