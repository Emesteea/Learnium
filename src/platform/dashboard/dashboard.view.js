import { renderUnderConstruction } from "../placeholders/under-construction.view.js";

export function renderDashboard(root) {
  renderUnderConstruction(root, {
    eyebrow: "Learnium",
    title: "Dashboard",
    lede: "Your learning overview will appear here.",
  });
}
