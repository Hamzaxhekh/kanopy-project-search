"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionState } from "@/types/actions";
import { getDatabase } from "@/server/database/connection";
import {
  acceptInvitation,
  login,
  logout,
  requestPasswordReset,
  resetPassword,
} from "@/server/auth/service";
import {
  assertSameOrigin,
  sessionCookie,
  setSessionCookie,
} from "@/server/auth/session";
import { actionError, field } from "@/server/http/actions";
import { logger } from "@/server/logger";

export async function loginAction(
  _state: ActionState,
  form: FormData,
): Promise<ActionState> {
  let token: string;
  try {
    await assertSameOrigin();
    token = (
      await login(await getDatabase(), {
        email: field(form, "email"),
        password: field(form, "password"),
      })
    ).token;
    await setSessionCookie(token);
  } catch (error) {
    return actionError(error);
  }
  redirect("/opportunities");
}

export async function logoutAction(): Promise<void> {
  await assertSameOrigin();
  const store = await cookies();
  await logout(await getDatabase(), store.get(sessionCookie)?.value);
  store.delete(sessionCookie);
  redirect("/login");
}

export async function acceptInvitationAction(
  _state: ActionState,
  form: FormData,
): Promise<ActionState> {
  try {
    await assertSameOrigin();
    await acceptInvitation(await getDatabase(), {
      token: field(form, "token"),
      name: field(form, "name"),
      password: field(form, "password"),
    });
  } catch (error) {
    return actionError(error);
  }
  redirect("/login?activated=1");
}

export async function forgotPasswordAction(
  _state: ActionState,
  form: FormData,
): Promise<ActionState> {
  try {
    await assertSameOrigin();
    await requestPasswordReset(await getDatabase(), field(form, "email"));
  } catch {
    logger.info("auth.recovery_request_processed");
  }
  return {
    success: true,
    message:
      "If an active account exists, password-reset instructions will be emailed. Delivery depends on your company's email configuration.",
  };
}

export async function resetPasswordAction(
  _state: ActionState,
  form: FormData,
): Promise<ActionState> {
  try {
    await assertSameOrigin();
    await resetPassword(await getDatabase(), {
      token: field(form, "token"),
      password: field(form, "password"),
    });
  } catch (error) {
    return actionError(error);
  }
  redirect("/login?reset=1");
}
