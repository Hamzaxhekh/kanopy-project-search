import assert from "node:assert/strict";
import { test } from "node:test";
import { createDataSource } from "../src/server/database/data-source";
import { getDatabasePath } from "../src/server/config/env";

test("SQLite initializes with safe defaults and executes queries", async () => {
  const database = createDataSource(":memory:");
  try {
    await database.initialize();
    assert.deepEqual(await database.query("SELECT 1 AS healthy"), [
      { healthy: 1 },
    ]);
    assert.deepEqual(await database.query("PRAGMA foreign_keys"), [
      { foreign_keys: 1 },
    ]);
    assert.deepEqual(await database.query("PRAGMA busy_timeout"), [
      { timeout: 5000 },
    ]);
    assert.equal(database.options.synchronize, false);
    assert.equal(database.options.migrationsRun, false);
    assert.equal(await database.showMigrations(), true);
    await database.runMigrations();
    assert.equal(await database.showMigrations(), false);
  } finally {
    if (database.isInitialized) await database.destroy();
  }
});

test("database path rejects an empty environment variable", () => {
  const previous = process.env.DATABASE_PATH;
  try {
    process.env.DATABASE_PATH = " ";
    assert.throws(getDatabasePath, /DATABASE_PATH must not be empty/);
    process.env.DATABASE_PATH = ":memory:";
    assert.equal(getDatabasePath(), ":memory:");
  } finally {
    if (previous === undefined) delete process.env.DATABASE_PATH;
    else process.env.DATABASE_PATH = previous;
  }
});
