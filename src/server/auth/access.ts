import type { Role, User, Viewer } from "@/types/domain";
import { assertRole } from "@/config/permissions";
import { one, type Database } from "../database/queries";

export async function authorize(
  db: Database,
  actorId: string,
  allowed: readonly Role[] = ["super_admin", "admin", "user"],
): Promise<Viewer> {
  const user = await one<User>(db, "SELECT * FROM users WHERE id=?", [actorId]);
  assertRole(user, allowed);
  return {
    id: user.id,
    email: user.email,
    full_name: user.full_name,
    role: user.role,
    status: user.status,
  };
}
