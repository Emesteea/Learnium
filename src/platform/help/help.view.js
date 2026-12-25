import { renderUnderConstruction } from "../placeholders/under-construction.view.js";

export function renderHelp(root) {
  renderUnderConstruction(root, {
    eyebrow: "Learnium",
    title: "Help",
    lede: "Guidance for using Learnium will appear here.",
  });
}
