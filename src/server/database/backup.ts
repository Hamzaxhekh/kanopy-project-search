import { mkdir, chmod } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { DataSource } from "typeorm";
import { AppError } from "../errors";

export async function backupDatabase(
  db: DataSource,
  destination: string,
): Promise<void> {
  if (!destination.trim() || !destination.endsWith(".sqlite"))
    throw new AppError("Provide a new .sqlite backup destination.");
  const path = resolve(/* turbopackIgnore: true */ destination);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await db.query("VACUUM INTO ?", [path]);
  await chmod(path, 0o600);
}
