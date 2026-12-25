import { defineManifest } from "../../sdk/index.js";

/**
 * Reference General Learning module used while the General Learning Notebook
 * implementation is absent. This is not a migration of General-Learning-Notebook.
 */
export const manifest = defineManifest({
  systemId: "general-learning",
  name: "General Learning",
  description:
    "Reference General Learning module for Learnium challenge workspaces.",
  version: "0.1.0",
  schemaVersion: 1,
  platformApiVersion: "1.0",
  entry: "./index.js",
});
