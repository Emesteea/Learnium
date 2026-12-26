import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import {
  LEARNIUM_DB_VERSION,
  CHALLENGES_STORE,
} from "../../src/core/database/learnium-db.js";
import {
  isRecognisedSystemId,
  listModuleCatalogue,
  lookupModule,
} from "../../src/core/modules/module-catalogue.js";
import { getRepoRoot } from "../helpers/install-template.js";

const FORBIDDEN_IMPORT = /from\s+["'][^"']*(?:src\/)?(?:core|app|platform)\//;

async function collectFiles(dir, files = []) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectFiles(fullPath, files);
    } else if (/\.(js|css|md)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

describe("Phase 3 Batch 1 boundaries", () => {
  it("keeps the catalogue and uses the Phase 4 Batch 2 schema version", () => {
    assert.equal(LEARNIUM_DB_VERSION, 3);
    assert.equal(CHALLENGES_STORE, "challenges");
    assert.deepEqual(
      listModuleCatalogue().map((entry) => entry.systemId),
      ["chess", "general-learning"],
    );
    assert.equal(isRecognisedSystemId("unknown-module"), false);
    assert.deepEqual(lookupModule("legacy-notebook"), {
      systemId: "legacy-notebook",
      name: "Unavailable",
      recognised: false,
      unavailable: true,
    });
  });

  it("keeps SDK and template away from Core internals and production discovery", async () => {
    const repoRoot = getRepoRoot();
    const files = [
      ...(await collectFiles(path.join(repoRoot, "src", "sdk"))),
      ...(await collectFiles(path.join(repoRoot, "templates", "official-module"))),
    ];

    for (const file of files) {
      if (!file.endsWith(".js")) continue;
      const source = await readFile(file, "utf8");
      assert.equal(
        FORBIDDEN_IMPORT.test(source),
        false,
        `${file} must not import Core, app, or platform internals`,
      );
      assert.equal(
        source.includes("learnium-local"),
        false,
        `${file} must not open the raw Learnium database`,
      );
    }

    const sdkIndex = await readFile(path.join(repoRoot, "src", "sdk", "index.js"), "utf8");
    assert.equal(sdkIndex.includes("import.meta.glob"), false);
    assert.equal(/function\s+discover|registerModule|loadModule|mountModule/.test(sdkIndex), false);
  });
});
