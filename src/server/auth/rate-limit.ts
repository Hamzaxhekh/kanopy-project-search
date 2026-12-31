import type { DataSource } from "typeorm";
import { now, one, write } from "../database/queries";
import { AppError } from "../errors";
import { tokenDigest } from "./credentials";

export async function rateLimit(
  db: DataSource,
  scope: string,
  identity: string,
  maximum: number,
  minutes = 15,
): Promise<void> {
  const key = `${scope}:${tokenDigest(identity)}`;
  const blocked = await write(db, async (manager) => {
    const time = now();
    const expires = new Date(Date.now() + minutes * 60000).toISOString();
    await manager.query(
      "INSERT INTO auth_rate_limits(key,attempts,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN expires_at<=? THEN 1 ELSE attempts+1 END, expires_at=CASE WHEN expires_at<=? THEN excluded.expires_at ELSE expires_at END",
      [key, expires, time, time],
    );
    return (
      (await one<{ attempts: number }>(
        manager,
        "SELECT attempts FROM auth_rate_limits WHERE key=?",
        [key],
      ))!.attempts > maximum
    );
  });
  if (blocked)
    throw new AppError("Too many attempts. Try again later.", "RATE_LIMITED");
}
