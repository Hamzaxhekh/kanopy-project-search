import { hash, verify } from "@node-rs/argon2";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

export const emailSchema = z.string().trim().toLowerCase().email().max(254);
export const passwordSchema = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(128);
export const nameSchema = z.string().trim().min(2).max(100);
export const tokenSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const tokenDigest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export const newToken = () => randomBytes(32).toString("hex");
export const hashPassword = (password: string) =>
  hash(passwordSchema.parse(password), {
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
export const verifyPassword = (stored: string, password: string) =>
  verify(stored, password);
let dummy: Promise<string> | undefined;
export const dummyPasswordHash = () => (dummy ??= hashPassword(newToken()));
