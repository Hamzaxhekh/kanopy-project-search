import { z } from "zod";
import type { DataSource } from "typeorm";
import { roles, type User } from "@/types/domain";
import { authorize } from "../auth/access";
import {
  emailSchema,
  nameSchema,
  newToken,
  tokenDigest,
} from "../auth/credentials";
import { rateLimit } from "../auth/rate-limit";
import {
  audit,
  now,
  one,
  uid,
  write,
  type Database,
} from "../database/queries";
import { AppError } from "../errors";
import { queueEmail } from "../notifications/outbox";

async function issueInvitation(
  db: Database,
  actorId: string,
  userId: string,
): Promise<void> {
  const token = newToken();
  const expires = new Date(Date.now() + 48 * 3600000).toISOString();
  await db.query(
    "UPDATE user_invitations SET revoked_at=? WHERE user_id=? AND accepted_at IS NULL AND revoked_at IS NULL",
    [now(), userId],
  );
  await db.query(
    "INSERT INTO user_invitations(id,user_id,token_digest,invited_by_user_id,expires_at) VALUES(?,?,?,?,?)",
    [uid(), userId, tokenDigest(token), actorId, expires],
  );
  await queueEmail(db, userId, "invitation", token, expires);
}

export async function inviteUser(
  db: DataSource,
  actorId: string,
  input: { email: string; name: string; role: string },
): Promise<void> {
  await authorize(db, actorId, ["super_admin"]);
  await rateLimit(db, "invite", actorId, 30, 60);
  const email = emailSchema.parse(input.email);
  const name = nameSchema.parse(input.name);
  const role = z.enum(roles).parse(input.role);
  await write(db, async (manager) => {
    await authorize(manager, actorId, ["super_admin"]);
    if (
      await one(manager, "SELECT id FROM users WHERE normalized_email=?", [
        email,
      ])
    )
      throw new AppError(
        "This email already has an account. Resend its pending invitation if needed.",
      );
    const id = uid();
    await manager.query(
      "INSERT INTO users(id,email,normalized_email,full_name,role,status,invited_by_user_id) VALUES(?,?,?,?,?,'invited',?)",
      [id, email, email, name, role, actorId],
    );
    await issueInvitation(manager, actorId, id);
    await audit(manager, actorId, "user.invited", "user", id, { role });
  });
}

export async function resendInvitation(
  db: DataSource,
  actorId: string,
  userId: string,
): Promise<void> {
  await authorize(db, actorId, ["super_admin"]);
  await rateLimit(db, "invite_resend", userId, 3, 60);
  await write(db, async (manager) => {
    await authorize(manager, actorId, ["super_admin"]);
    const user = await one<User>(manager, "SELECT * FROM users WHERE id=?", [
      userId,
    ]);
    if (!user || user.status !== "invited")
      throw new AppError("Only pending invitations can be resent.");
    await issueInvitation(manager, actorId, userId);
    await audit(manager, actorId, "invitation.resent", "user", userId);
  });
}

export async function updateUser(
  db: DataSource,
  actorId: string,
  input: { userId: string; role: string; status: string },
): Promise<void> {
  const role = z.enum(roles).parse(input.role);
  const status = z.enum(["active", "deactivated"]).parse(input.status);
  await write(db, async (manager) => {
    await authorize(manager, actorId, ["super_admin"]);
    const user = await one<User>(manager, "SELECT * FROM users WHERE id=?", [
      input.userId,
    ]);
    if (!user) throw new AppError("Account not found.");
    if (status === "active" && !user.password_hash)
      throw new AppError("This account must accept an invitation first.");
    if (
      user.role === "super_admin" &&
      user.status === "active" &&
      (role !== "super_admin" || status !== "active")
    ) {
      const count = await one<{ count: number }>(
        manager,
        "SELECT count(*) count FROM users WHERE role='super_admin' AND status='active'",
      );
      if (count!.count <= 1)
        throw new AppError(
          "The last active Super Admin cannot be deactivated or demoted.",
        );
    }
    await manager.query(
      "UPDATE users SET role=?,status=?,updated_at=? WHERE id=?",
      [role, status, now(), user.id],
    );
    if (status === "deactivated" || role !== user.role) {
      await manager.query(
        "UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL",
        [now(), user.id],
      );
    }
    if (status === "deactivated") {
      await manager.query(
        "UPDATE user_invitations SET revoked_at=? WHERE user_id=? AND accepted_at IS NULL AND revoked_at IS NULL",
        [now(), user.id],
      );
      await manager.query(
        "UPDATE password_reset_tokens SET revoked_at=? WHERE user_id=? AND used_at IS NULL AND revoked_at IS NULL",
        [now(), user.id],
      );
      await manager.query(
        "UPDATE email_outbox SET status='cancelled',payload_json='{}',updated_at=? WHERE recipient_user_id=? AND status IN ('pending','failed')",
        [now(), user.id],
      );
    }
    await audit(manager, actorId, "user.updated", "user", user.id, {
      previousRole: user.role,
      role,
      previousStatus: user.status,
      status,
    });
  });
}

export async function revokeUserSessions(
  db: DataSource,
  actorId: string,
  userId: string,
): Promise<void> {
  await write(db, async (manager) => {
    await authorize(manager, actorId, ["super_admin"]);
    await manager.query(
      "UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL",
      [now(), userId],
    );
    await audit(manager, actorId, "user.sessions_revoked", "user", userId);
  });
}
