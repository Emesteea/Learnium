import { defineManifest } from "../../sdk/index.js";

/**
 * Chess Notebook module for Learnium. Permanent id `chess`.
 * Batch 3 adds board, Train, Analyse, sessions, annotations, Excel import,
 * and export-only challenge backup through platform.storage. Chess Notebook
 * IndexedDB, restore, and Drive stay out.
 */
export const manifest = defineManifest({
  systemId: "chess",
  name: "Chess",
  description:
    "Chess Notebook study workspace for a Learnium challenge. Challenge records stay in Learnium Core.",
  version: "1.3.0",
  schemaVersion: 1,
  platformApiVersion: "1.0",
  entry: "./index.js",
});
