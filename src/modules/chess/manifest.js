import { defineManifest } from "../../sdk/index.js";

/**
 * Chess Notebook module for Learnium. Permanent id `chess`.
 * Batch 2 adds syllabus records, forms, and nested Items through
 * platform.storage. Chess Notebook IndexedDB, backup, and Drive stay out.
 */
export const manifest = defineManifest({
  systemId: "chess",
  name: "Chess",
  description:
    "Chess Notebook study workspace for a Learnium challenge. Challenge records stay in Learnium Core.",
  version: "1.2.0",
  schemaVersion: 1,
  platformApiVersion: "1.0",
  entry: "./index.js",
});
