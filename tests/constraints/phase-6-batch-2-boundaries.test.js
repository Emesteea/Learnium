import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import { LEARNIUM_DB_VERSION } from "../../src/core/database/schema.js";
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

describe("Phase 6 Batch 2 boundaries", () => {
  it("keeps schema version 4 and Chess syllabus isolation", async () => {
    assert.equal(LEARNIUM_DB_VERSION, 4);

    const repoRoot = getRepoRoot();
    const files = await collectFiles(path.join(repoRoot, "src", "modules", "chess"));
    const manifest = await readFile(
      path.join(repoRoot, "src", "modules", "chess", "manifest.js"),
      "utf8",
    );
    const general = await readFile(
      path.join(repoRoot, "src", "modules", "general-learning", "manifest.js"),
      "utf8",
    );
    const packageJson = JSON.parse(
      await readFile(path.join(repoRoot, "package.json"), "utf8"),
    );

    assert.match(manifest, /systemId: "chess"/);
    assert.match(manifest, /version: "1.3.0"/);
    assert.match(general, /version: "0.1.0"/);
    assert.equal(Boolean(packageJson.dependencies?.["chess.js"]), true);
    assert.equal(Boolean(packageJson.dependencies?.xlsx), true);

    for (const file of files) {
      if (!file.endsWith(".js")) continue;
      const source = await readFile(file, "utf8");
      assert.equal(
        FORBIDDEN_IMPORT.test(source),
        false,
        `${file} must not import Core, app, or platform internals`,
      );
      assert.equal(
        source.includes("learnium-local") ||
          source.includes("chess-notebook-local") ||
          source.includes("indexedDB.open") ||
          source.includes("googleapis.com") ||
          source.includes("replaceAllData"),
        false,
        `${file} must not open IndexedDB, restore Chess backups, or call Google APIs`,
      );
    }
  });
});
