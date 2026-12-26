import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import { LEARNIUM_DB_VERSION } from "../../src/core/database/schema.js";
import { getRepoRoot } from "../helpers/install-template.js";

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(fullPath)));
    else files.push(fullPath);
  }
  return files;
}

describe("Phase 5 Batch 1 boundaries", () => {
  it("keeps IndexedDB at version 3 and does not add sync stores", async () => {
    const repoRoot = getRepoRoot();
    const schema = await readFile(
      path.join(repoRoot, "src", "core", "database", "schema.js"),
      "utf8",
    );
    assert.equal(LEARNIUM_DB_VERSION, 3);
    assert.equal(schema.includes("syncOutbox"), false);
    assert.equal(schema.includes("syncConflicts"), false);
    assert.equal(schema.includes("appliedRemote"), false);
    assert.match(schema, /LEARNIUM_DB_VERSION = 3/);
  });

  it("keeps Drive access in Core and read-only", async () => {
    const repoRoot = getRepoRoot();
    const adapter = await readFile(
      path.join(repoRoot, "src", "core", "drive", "drive-adapter.js"),
      "utf8",
    );
    const auth = await readFile(
      path.join(repoRoot, "src", "core", "drive", "google-auth.js"),
      "utf8",
    );
    const startup = await readFile(path.join(repoRoot, "src", "app", "start-app.js"), "utf8");
    const settings = await readFile(
      path.join(repoRoot, "src", "platform", "settings", "settings.view.js"),
      "utf8",
    );

    assert.match(adapter, /method: "GET"/);
    assert.equal(adapter.includes("uploadType"), false);
    assert.equal(adapter.includes("resumable"), false);
    assert.equal(/\bPOST\b|\bPATCH\b|\bPUT\b|\bDELETE\b/.test(adapter), false);
    assert.equal(auth.includes("localStorage"), false);
    assert.equal(auth.includes("sessionStorage"), false);
    assert.equal(auth.includes("indexedDB"), false);
    assert.equal(startup.includes("drive"), false);
    assert.match(settings, /Connect/);
    assert.match(settings, /Disconnect/);
    assert.match(settings, /Reconnect/);
    assert.equal(settings.includes("syncOutbox"), false);
  });

  it("does not let modules or the SDK import Drive", async () => {
    const repoRoot = getRepoRoot();
    const files = [
      ...(await walk(path.join(repoRoot, "src", "modules"))),
      ...(await walk(path.join(repoRoot, "src", "sdk"))),
    ].filter((file) => file.endsWith(".js"));

    for (const file of files) {
      const source = await readFile(file, "utf8");
      assert.equal(source.includes("core/drive"), false, file);
      assert.equal(source.includes("googleapis.com"), false, file);
    }
  });

  it("does not hardcode a Google client secret or a real client ID", async () => {
    const repoRoot = getRepoRoot();
    const files = [
      ...(await walk(path.join(repoRoot, "src"))),
      path.join(repoRoot, ".github", "workflows", "deploy.yml"),
      path.join(repoRoot, ".env.example"),
    ].filter((file) => /\.(js|yml|example)$/.test(file));

    for (const file of files) {
      const source = await readFile(file, "utf8");
      assert.equal(source.includes("client_secret"), false, file);
      assert.equal(source.includes("GOOGLE_CLIENT_SECRET"), false, file);
      assert.equal(/[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com/.test(source), false, file);
    }

    const workflow = await readFile(
      path.join(repoRoot, ".github", "workflows", "deploy.yml"),
      "utf8",
    );
    assert.match(workflow, /vars\.VITE_GOOGLE_CLIENT_ID/);
  });
});
