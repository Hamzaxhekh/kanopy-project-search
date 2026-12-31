import type { Role, Viewer } from "@/types/domain";
import { AppError } from "@/server/errors";

export const canManage = (role: Role) =>
  role === "super_admin" || role === "admin";
export const isSuperAdmin = (role: Role) => role === "super_admin";

export function assertRole(
  user: Viewer | undefined,
  allowed: readonly Role[],
): asserts user is Viewer {
  if (!user || user.status !== "active" || !allowed.includes(user.role))
    throw new AppError(
      "You do not have permission to perform this action.",
      "FORBIDDEN",
    );
}
