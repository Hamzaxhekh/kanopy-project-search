import { loadEnvConfig } from "@next/env";
import { createDataSource } from "../src/server/database/data-source";
import { logger } from "../src/server/logger";

async function main(): Promise<void> {
  loadEnvConfig(process.cwd());
  const command = process.argv[2];

  if (command !== "migrate" && command !== "status") {
    throw new Error("Use db:migrate or db:status.");
  }

  const database = createDataSource();
  try {
    await database.initialize();
    if (command === "migrate") {
      const applied = await database.runMigrations({ transaction: "all" });
      logger.info("database.migrations_applied", { count: applied.length });
    } else {
      logger.info("database.migration_status", {
        pending: await database.showMigrations(),
      });
    }
  } finally {
    if (database.isInitialized) await database.destroy();
  }
}

main().catch(() => {
  logger.error("database.command_failed", {
    reason: "Check database configuration and registered migrations.",
  });
  process.exitCode = 1;
});
