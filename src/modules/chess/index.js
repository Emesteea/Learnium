import {
  assertChallengeContext,
  assertCompatibleManifest,
  assertModuleInstance,
  assertMountArgs,
  assertPlatform,
} from "../../sdk/index.js";
import { manifest } from "./manifest.js";
import { createWorkspacePage } from "./pages/workspace.page.js";
import { createActivityService } from "./services/activity-service.js";
import { createEntriesService } from "./services/entries-service.js";
import { createNotesService } from "./services/notes-service.js";
import { createChessStoragePort } from "./services/storage-port.js";

export { manifest };

export function createModule(platform) {
  assertCompatibleManifest(manifest);
  assertPlatform(platform, manifest.systemId);

  const storage = createChessStoragePort(platform);
  const notesService = createNotesService(storage);
  const entriesService = createEntriesService(storage);
  const activityService = createActivityService(storage);
  let page = null;

  const instance = {
    manifest,

    async mount(args) {
      const { root, challenge } = assertMountArgs(args);
      const snapshot = assertChallengeContext(challenge, manifest.systemId);
      page = createWorkspacePage({
        root,
        challenge: snapshot,
        platform,
        notesService,
        entriesService,
        activityService,
      });
      await page.mount();
    },

    async unmount() {
      if (page) {
        await page.unmount();
        page = null;
      }
    },
  };

  return assertModuleInstance(instance);
}
