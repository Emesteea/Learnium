import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import {
  LEARNIUM_DB_VERSION,
  CHALLENGES_STORE,
} from "../../src/core/database/learnium-db.js";
import { getRepoRoot } from "../helpers/install-template.js";

describe("Phase 3 Batch 3 boundaries", () => {
  it("keeps the Phase 4 Batch 1 schema and does not add previewer stores", () => {
    assert.equal(LEARNIUM_DB_VERSION, 2);
    assert.equal(CHALLENGES_STORE, "challenges");
  });

  it("uses the production Runtime lifecycle and isolated test context", async () => {
    const repoRoot = getRepoRoot();
    const previewer = await readFile(
      path.join(repoRoot, "src", "core", "modules", "module-previewer.js"),
      "utf8",
    );
    const view = await readFile(
      path.join(repoRoot, "src", "platform", "previewer", "previewer.view.js"),
      "utf8",
    );
    const context = await readFile(
      path.join(repoRoot, "src", "core", "modules", "previewer-context.js"),
      "utf8",
    );
    const router = await readFile(path.join(repoRoot, "src", "app", "router.js"), "utf8");
    const runtime = await readFile(
      path.join(repoRoot, "src", "core", "modules", "module-runtime.js"),
      "utf8",
    );

    assert.match(previewer, /runtime\.mount/);
    assert.match(previewer, /runtime\.unmount/);
    assert.match(previewer, /createPreviewerTestChallenge/);
    assert.equal(previewer.includes("challenge-repository"), false);
    assert.equal(view.includes("challenge-repository"), false);
    assert.equal(view.includes("createChallenge"), false);
    assert.equal(context.includes("previewer-test-"), true);
    assert.match(router, /getModuleRuntime\(\)\.unmount/);
    assert.match(router, /previewer/);
    assert.match(runtime, /createModule\(platform\)/);
    assert.equal(/\binit\(|\bdestroy\(|\bgetSchema\(/.test(previewer), false);
    assert.equal(/\binit\(|\bdestroy\(|\bgetSchema\(/.test(runtime), false);
  });

  it("does not claim previewer storage is persistent", async () => {
    const repoRoot = getRepoRoot();
    const view = await readFile(
      path.join(repoRoot, "src", "platform", "previewer", "previewer.view.js"),
      "utf8",
    );
    assert.match(view, /in-memory platform storage/);
    assert.match(view, /not saved to IndexedDB/);
    assert.match(view, /isolated test challenge/);
  });
});
