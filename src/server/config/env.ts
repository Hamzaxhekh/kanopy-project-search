import { resolve } from "node:path";

export function getDatabasePath(): string {
  const value = process.env.DATABASE_PATH ?? "./data/app.sqlite";

  if (!value.trim()) {
    throw new Error("DATABASE_PATH must not be empty.");
  }

  return value === ":memory:"
    ? value
    : resolve(/* turbopackIgnore: true */ value);
}
