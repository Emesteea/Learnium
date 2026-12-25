import { defineManifest } from "../../sdk/index.js";

/**
 * Official starter manifest. After copying this folder to
 * src/modules/<systemId>/, replace systemId, name, description, and version.
 * Never derive systemId from the display name.
 */
export const manifest = defineManifest({
  systemId: "starter",
  name: "Starter Module",
  description: "Official Learnium starter module for challenge-scoped notes.",
  version: "0.1.0",
  schemaVersion: 1,
  platformApiVersion: "1.0",
  entry: "./index.js",
});
