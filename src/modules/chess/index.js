import {
  assertChallengeContext,
  assertCompatibleManifest,
  assertModuleInstance,
  assertMountArgs,
  assertPlatform,
} from "../../sdk/index.js";
import { manifest } from "./manifest.js";
import { createWorkspacePage } from "./pages/workspace.page.js";
import { createNotesService } from "./services/notes-service.js";

export { manifest };

export function createModule(platform) {
  assertCompatibleManifest(manifest);
  assertPlatform(platform, manifest.systemId);

  const notesService = createNotesService(platform);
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
