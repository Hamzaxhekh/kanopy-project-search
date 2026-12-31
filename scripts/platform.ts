import { loadEnvConfig } from "@next/env";
import { parseArgs } from "node:util";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { uid } from "../src/server/database/queries";
import { createDataSource } from "../src/server/database/data-source";
import { initializePlatform } from "../src/server/database/seed";
import { bootstrapSuperAdmin } from "../src/server/auth/service";
import { importSource } from "../src/server/ingestion/service";
import { deliverEmails } from "../src/server/notifications/outbox";
import { now, rows } from "../src/server/database/queries";
import { logger } from "../src/server/logger";
import { AppError } from "../src/server/errors";
import type { Source } from "../src/types/domain";

async function passwordPrompt(): Promise<string> {
  if (process.env.BOOTSTRAP_PASSWORD) return process.env.BOOTSTRAP_PASSWORD;
  if (!stdin.isTTY)
    throw new AppError(
      "Set BOOTSTRAP_PASSWORD through a secure environment, or run the bootstrap command in an interactive terminal.",
    );
  stdout.write("Password (at least 12 characters; hidden): ");
  return new Promise((resolve, reject) => {
    let password = "";
    stdin.setRawMode(true);
    stdin.resume();
    const cleanup = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener("data", onData);
      stdout.write("\n");
    };
    const onData = (chunk: Buffer) => {
      for (const character of chunk.toString()) {
        if (character === "\r" || character === "\n") {
          cleanup();
          resolve(password);
          return;
        }
        if (character === "\u0003") {
          cleanup();
          reject(new AppError("Setup cancelled."));
          return;
        }
        if (character === "\u007f" || character === "\b")
          password = password.slice(0, -1);
        else if (character >= " ") password += character;
      }
    };
    stdin.on("data", onData);
  });
}

async function main(): Promise<void> {
  loadEnvConfig(process.cwd());
  const { positionals, values } = parseArgs({
    options: {
      email: { type: "string" },
      name: { type: "string" },
      watch: { type: "boolean", default: false },
      "save-credentials": { type: "boolean", default: false },
    },
    allowPositionals: true,
  });
  const command = positionals[0];
  const db = createDataSource();
  await db.initialize();
  try {
    if (await db.showMigrations())
      throw new AppError("Apply database migrations first: npm run db:migrate");
    if (command === "seed") {
      await initializePlatform(db);
      logger.info("platform.initialized");
    } else if (command === "bootstrap") {
      let email = values.email;
      let name = values.name;
      if ((!email || !name) && stdin.isTTY) {
        const prompt = createInterface({ input: stdin, output: stdout });
        email ??= await prompt.question("Super Admin email: ");
        name ??= await prompt.question("Full name: ");
        prompt.close();
      }
      if (!email || !name)
        throw new AppError(
          "Provide --email and --name, or use an interactive terminal.",
        );
      if (values["save-credentials"] && process.env.NODE_ENV === "production") {
        throw new AppError(
          "Saving bootstrap credentials is only available for local development.",
        );
      }
      const password = await passwordPrompt();
      await bootstrapSuperAdmin(db, { email, name, password });
      if (values["save-credentials"]) {
        const path = join(
          process.cwd(),
          "data",
          `super-admin-credentials-${uid()}.json`,
        );
        await writeFile(
          path,
          JSON.stringify({ email, password }, null, 2) + "\n",
          { mode: 0o600, flag: "wx" },
        );
        logger.info("super_admin.credentials_saved", { path });
      }
      logger.info("super_admin.created");
    } else if (command === "import") {
      const sources = await rows<Source>(
        db,
        "SELECT * FROM sources WHERE enabled=1 ORDER BY key",
      );
      for (const source of sources)
        logger.info("source.import_result", {
          source: source.key,
          ...(await importSource(db, { sourceId: source.id, trigger: "cli" })),
        });
    } else if (command === "worker") {
      let stopping = false;
      process.once("SIGINT", () => {
        stopping = true;
      });
      process.once("SIGTERM", () => {
        stopping = true;
      });
      do {
        const sources = await rows<Source>(
          db,
          "SELECT * FROM sources WHERE enabled=1",
        );
        for (const source of sources) {
          if (
            !source.last_attempt_at ||
            Date.parse(source.last_attempt_at) +
              source.schedule_minutes * 60000 <=
              Date.now()
          ) {
            try {
              await importSource(db, {
                sourceId: source.id,
                trigger: "scheduled",
              });
            } catch {
              logger.error("worker.source_import_failed", {
                sourceId: source.id,
              });
            }
          }
        }
        logger.info("worker.email_result", { ...(await deliverEmails(db)) });
        await db.query("DELETE FROM auth_rate_limits WHERE expires_at<?", [
          now(),
        ]);
        await db.query("DELETE FROM sessions WHERE expires_at<?", [now()]);
        await db.query(
          "UPDATE email_outbox SET payload_json='{}',status='failed',safe_error_code='RETRY_LIMIT' WHERE status='sending' AND locked_until<? AND attempt_count>=5",
          [now()],
        );
        await db.query(
          "UPDATE email_outbox SET payload_json='{}',status='cancelled',safe_error_code='DELIVERY_EXPIRED' WHERE status IN ('pending','failed') AND created_at<?",
          [new Date(Date.now() - 48 * 3600000).toISOString()],
        );
        await db.query("DELETE FROM password_reset_tokens WHERE expires_at<?", [
          new Date(Date.now() - 7 * 86400000).toISOString(),
        ]);
        await db.query("DELETE FROM user_invitations WHERE expires_at<?", [
          new Date(Date.now() - 30 * 86400000).toISOString(),
        ]);
        if (!values.watch || stopping) break;
        await new Promise((resolve) => setTimeout(resolve, 30000));
      } while (!stopping);
    } else throw new AppError("Use seed, bootstrap, import, or worker.");
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  logger.error("platform.command_failed", {
    reason:
      error instanceof AppError
        ? error.message
        : "Check input, migrations, and environment configuration.",
  });
  process.exitCode = 1;
});
