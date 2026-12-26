import { defineManifest } from "../../sdk/index.js";

/**
 * Chess Notebook module for Learnium. Permanent id `chess`.
 * Batch 1 adapts the entry, manifest, challenge context, and UI boundary.
 * Chess Notebook IndexedDB, backup, and Drive stay out of this module.
 */
export const manifest = defineManifest({
  systemId: "chess",
  name: "Chess",
  description:
    "Chess Notebook study workspace for a Learnium challenge. Challenge records stay in Learnium Core.",
  version: "1.1.0",
  schemaVersion: 1,
  platformApiVersion: "1.0",
  entry: "./index.js",
});
