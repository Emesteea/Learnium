import { defineManifest } from "../../sdk/index.js";

/**
 * Reference Chess module used while the Chess Notebook implementation is
 * absent. This is not a migration of Chess-Notebook.
 */
export const manifest = defineManifest({
  systemId: "chess",
  name: "Chess",
  description: "Reference Chess module for Learnium challenge workspaces.",
  version: "0.1.0",
  schemaVersion: 1,
  platformApiVersion: "1.0",
  entry: "./index.js",
});
