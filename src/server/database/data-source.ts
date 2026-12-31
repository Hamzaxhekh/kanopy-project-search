import "reflect-metadata";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DataSource } from "typeorm";
import { getDatabasePath } from "../config/env";
import { entities } from "./entities";
import { migrations } from "./migrations";

export function createDataSource(database = getDatabasePath()): DataSource {
  if (database !== ":memory:") {
    mkdirSync(dirname(database), { recursive: true });
  }

  return new DataSource({
    type: "better-sqlite3",
    database,
    entities,
    migrations,
    synchronize: false,
    migrationsRun: false,
    logging: false,
    enableWAL: true,
    prepareDatabase(connection) {
      connection.pragma("foreign_keys = ON");
      connection.pragma("busy_timeout = 5000");
    },
  });
}
