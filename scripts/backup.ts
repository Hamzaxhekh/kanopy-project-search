import { loadEnvConfig } from "@next/env";
import { createDataSource } from "../src/server/database/data-source";
import { backupDatabase } from "../src/server/database/backup";
import { logger } from "../src/server/logger";

async function main(): Promise<void> {
  loadEnvConfig(process.cwd());
  const destination = process.argv[2];
  if (!destination) throw new Error("Provide a new backup destination.");
  const db = createDataSource();
  await db.initialize();
  try {
    await backupDatabase(db, destination);
    logger.info("database.backup_created");
  } finally {
    await db.destroy();
  }
}
main().catch(() => {
  logger.error("database.backup_failed", {
    reason:
      "Provide a writable, unused .sqlite destination and verify database access.",
  });
  process.exitCode = 1;
});
