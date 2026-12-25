import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertCreateModuleExport,
  validateManifest,
} from "../../src/sdk/index.js";
import {
  createFakePlatform,
  createFakeRoot,
  installTemplateForTest,
} from "../helpers/install-template.js";

describe("official module template", () => {
  it("copies into src/modules/<systemId>/ and loads with installed SDK paths", async () => {
    const installed = await installTemplateForTest();
    const manifestModule = await import(installed.manifestUrl);
    const entryModule = await import(installed.entryUrl);

    const manifestResult = validateManifest(manifestModule.manifest);
    assert.equal(manifestResult.ok, true);
    assert.equal(manifestModule.manifest.systemId, "starter");

    const createModule = assertCreateModuleExport(entryModule);
    const platform = createFakePlatform("starter");
    const instance = createModule(platform);
    const root = createFakeRoot();
    const challenge = {
      challengeId: "challenge-1",
      systemId: "starter",
      title: "Starter challenge",
      status: "active",
      description: "Template check",
    };

    await instance.mount({ root, challenge });
    assert.match(root.innerHTML, /Starter challenge/);
    assert.match(root.innerHTML, /No notes for this challenge yet/);
    assert.equal(root.listenerCount(), 2);

    const notes = await platform.storage.get("challenge-1");
    assert.equal(notes, undefined);

    await instance.unmount();
    assert.equal(root.innerHTML, "");
    assert.equal(root.listenerCount(), 0);
  });

  it("stores notes through platform.storage keyed by challengeId", async () => {
    const installed = await installTemplateForTest();
    const { createModule } = await import(installed.entryUrl);
    const platform = createFakePlatform("starter");
    const instance = createModule(platform);
    const notesServiceModule = await import(
      new URL("./services/notes-service.js", installed.entryUrl).href
    );
    const service = notesServiceModule.createNotesService(platform);

    const notes = await service.addNote("challenge-1", "Remember this");
    assert.equal(notes.length, 1);
    assert.equal(notes[0].text, "Remember this");

    const stored = await platform.storage.get("challenge-1");
    assert.equal(stored.challengeId, "challenge-1");
    assert.equal(stored.notes.length, 1);

    await instance.unmount();
  });

  it("rejects empty note text", async () => {
    const installed = await installTemplateForTest();
    const domain = await import(
      new URL("./domain/notes.js", installed.entryUrl).href
    );
    assert.equal(domain.validateNoteText("   ").ok, false);
    assert.throws(() => domain.createNote(""), /Note text is required/);
  });
});
