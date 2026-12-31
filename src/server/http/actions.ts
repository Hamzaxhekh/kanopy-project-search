import "server-only";
import { ZodError } from "zod";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/types/actions";
import { AppError } from "../errors";
import { logger } from "../logger";
import { assertSameOrigin } from "../auth/session";

export const field = (form: FormData, key: string): string => {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
};

export function actionError(error: unknown): ActionState {
  if (error instanceof AppError)
    return { success: false, message: error.message };
  if (error instanceof ZodError)
    return {
      success: false,
      message: error.issues[0]?.message ?? "Check the submitted fields.",
    };
  logger.error("action.failed");
  return {
    success: false,
    message:
      "This action could not be completed. Try again or contact your Super Admin.",
  };
}

export async function perform(
  operation: () => Promise<void>,
  message: string,
): Promise<ActionState> {
  try {
    await assertSameOrigin();
    await operation();
  } catch (error) {
    return actionError(error);
  }
  revalidatePath("/", "layout");
  return { success: true, message };
}
