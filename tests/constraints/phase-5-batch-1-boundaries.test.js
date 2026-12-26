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

describe("Phase 5 Batch 3 boundaries", () => {
  it("upgrades IndexedDB to version 4 and adds sync stores", async () => {
    const repoRoot = getRepoRoot();
    const schema = await readFile(
      path.join(repoRoot, "src", "core", "database", "schema.js"),
      "utf8",
    );
    assert.equal(LEARNIUM_DB_VERSION, 4);
    assert.equal(schema.includes("syncOutbox"), true);
    assert.equal(schema.includes("syncConflicts"), true);
    assert.equal(schema.includes("appliedRemote"), true);
    assert.match(schema, /LEARNIUM_DB_VERSION = 4/);
  });

  it("keeps Drive access in Core and uses the appdata scope", async () => {
    const repoRoot = getRepoRoot();
    const adapter = await readFile(
      path.join(repoRoot, "src", "core", "drive", "drive-adapter.js"),
      "utf8",
    );
    const auth = await readFile(
      path.join(repoRoot, "src", "core", "drive", "google-auth.js"),
      "utf8",
    );
    const settings = await readFile(
      path.join(repoRoot, "src", "platform", "settings", "settings.view.js"),
      "utf8",
    );
    const diagnostic = await readFile(
      path.join(repoRoot, "src", "core", "sync", "drive-dataset-diagnostic.js"),
      "utf8",
    );
    const consistency = await readFile(
      path.join(repoRoot, "src", "core", "sync", "dataset-consistency.js"),
      "utf8",
    );

    assert.match(adapter, /spaces: "appDataFolder"/);
    assert.match(adapter, /uploadType=resumable/);
    assert.equal(auth.includes("localStorage"), false);
    assert.equal(auth.includes("sessionStorage"), false);
    assert.equal(auth.includes("indexedDB"), false);
    assert.match(settings, /Connect/);
    assert.match(settings, /Disconnect/);
    assert.match(settings, /Reconnect/);
    assert.match(settings, /Keep separate/);
    assert.match(settings, /Join without replacing/);
    assert.match(settings, /Google Drive Dataset Verification \(Diagnostic\)/);
    assert.match(settings, /Local vs Remote Dataset Consistency/);
    assert.match(settings, /Keep local/);
    assert.match(settings, /Keep remote/);
    assert.match(settings, /Keep both/);
    assert.match(settings, /Reconnect required/);
    assert.match(settings, /Google requires reconnection/);
    assert.match(auth, /reauthoriseGoogleDrive/);
    assert.equal(auth.includes("refresh_token"), false);
    assert.equal(diagnostic.includes("createAppDataFile"), false);
    assert.equal(diagnostic.includes("updateOwnDeviceFile"), false);
    assert.equal(diagnostic.includes("writeSyncCursors"), false);
    assert.equal(diagnostic.includes("publishCompleteDataset"), false);
    assert.equal(diagnostic.includes("restoreRemoteDataset"), false);
    assert.equal(consistency.includes("createAppDataFile"), false);
    assert.equal(consistency.includes("writeSyncCursors"), false);
    assert.equal(consistency.includes("restoreRemoteDataset"), false);
    assert.equal(consistency.includes("applyJournalPack"), false);
  });

  it("does not let modules or the SDK import Drive or sync", async () => {
    const repoRoot = getRepoRoot();
    const files = [
      ...(await walk(path.join(repoRoot, "src", "modules"))),
      ...(await walk(path.join(repoRoot, "src", "sdk"))),
    ].filter((file) => file.endsWith(".js"));

    for (const file of files) {
      const source = await readFile(file, "utf8");
      assert.equal(source.includes("core/drive"), false, file);
      assert.equal(source.includes("core/sync"), false, file);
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
