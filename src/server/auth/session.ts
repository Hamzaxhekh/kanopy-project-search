import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Role } from "@/types/domain";
import { getDatabase } from "../database/connection";
import { AppError } from "../errors";
import { sessionSeconds, sessionUser } from "./service";

export const sessionCookie =
  process.env.NODE_ENV === "production"
    ? "__Host-procurement-session"
    : "procurement-session";
export const currentUser = cache(async () =>
  sessionUser(await getDatabase(), (await cookies()).get(sessionCookie)?.value),
);

export async function requireUser(allowed?: readonly Role[]) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (allowed && !allowed.includes(user.role)) redirect("/access-denied");
  return user;
}

export async function setSessionCookie(token: string): Promise<void> {
  (await cookies()).set(sessionCookie, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: sessionSeconds,
  });
}

export async function assertSameOrigin(): Promise<void> {
  const requestHeaders = await headers();
  const origin = requestHeaders.get("origin");
  const expected = process.env.APP_URL
    ? new URL(process.env.APP_URL).origin
    : undefined;
  let valid = false;
  try {
    valid = Boolean(
      origin &&
      (expected
        ? origin === expected
        : new URL(origin).host === requestHeaders.get("host")),
    );
  } catch {
    valid = false;
  }
  if (!valid)
    throw new AppError(
      "This request could not be verified. Refresh the page and try again.",
      "INVALID_ORIGIN",
    );
}
