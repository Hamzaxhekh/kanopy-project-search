import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { createDataSource } from "../src/server/database/data-source";
import { backupDatabase } from "../src/server/database/backup";
import { initializePlatform } from "../src/server/database/seed";

test("SQLite-aware backup can be reopened, preserves data, and refuses to overwrite", async () => {
  const root = join(process.cwd(), "data");
  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(join(root, "backup-test-"));
  const path = join(directory, "snapshot.sqlite");
  const source = createDataSource(":memory:");
  const restored = createDataSource(path);
  try {
    await source.initialize();
    await source.runMigrations();
    await initializePlatform(source);
    await backupDatabase(source, path);
    assert.equal((await stat(path)).mode & 0o777, 0o600);
    await assert.rejects(backupDatabase(source, path));
    await restored.initialize();
    assert.equal(await restored.showMigrations(), false);
    assert.equal((await restored.query("SELECT id FROM sources")).length, 3);
    assert.deepEqual(await restored.query("PRAGMA integrity_check"), [
      { integrity_check: "ok" },
    ]);
  } finally {
    if (restored.isInitialized) await restored.destroy();
    if (source.isInitialized) await source.destroy();
    await rm(directory, { recursive: true });
  }
});
