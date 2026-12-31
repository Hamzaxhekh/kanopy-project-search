import type { DataSource } from "typeorm";
import { z } from "zod";
import type { User, Viewer } from "@/types/domain";
import { UserEntity } from "../database/entities/models";
import { audit, now, one, uid, write } from "../database/queries";
import { AppError } from "../errors";
import { queueEmail } from "../notifications/outbox";
import {
  dummyPasswordHash,
  emailSchema,
  hashPassword,
  nameSchema,
  newToken,
  passwordSchema,
  tokenDigest,
  tokenSchema,
  verifyPassword,
} from "./credentials";
import { rateLimit } from "./rate-limit";

export const sessionSeconds = 60 * 60 * 12;
const future = (seconds: number) =>
  new Date(Date.now() + seconds * 1000).toISOString();
const viewer = (user: User): Viewer => ({
  id: user.id,
  email: user.email,
  full_name: user.full_name,
  role: user.role,
  status: user.status,
});

export async function bootstrapSuperAdmin(
  db: DataSource,
  input: { email: string; name: string; password: string },
): Promise<void> {
  const email = emailSchema.parse(input.email);
  const name = nameSchema.parse(input.name);
  const password = await hashPassword(input.password);
  await write(db, async (manager) => {
    if (
      await one(
        manager,
        "SELECT id FROM users WHERE role='super_admin' LIMIT 1",
      )
    )
      throw new AppError(
        "A Super Admin already exists. Use the invitation workflow.",
      );
    const id = uid();
    await manager.query(
      "INSERT INTO users(id,email,normalized_email,full_name,password_hash,role,status,activated_at) VALUES(?,?,?,?,?,'super_admin','active',?)",
      [id, email, email, name, password, now()],
    );
    await audit(manager, id, "super_admin.bootstrapped", "user", id);
  });
}

export async function login(
  db: DataSource,
  input: { email: string; password: string },
): Promise<{ token: string; user: Viewer }> {
  const email = emailSchema.parse(input.email);
  const password = z.string().min(1).max(128).parse(input.password);
  await rateLimit(db, "login", email, 10);
  await rateLimit(db, "login_global", "all", 500);
  const user = await db
    .getRepository(UserEntity)
    .findOneBy({ normalized_email: email });
  const valid = await verifyPassword(
    user?.password_hash ?? (await dummyPasswordHash()),
    password,
  ).catch(() => false);
  if (!valid || !user || user.status !== "active" || !user.password_hash)
    throw new AppError("Invalid email or password.", "INVALID_CREDENTIALS");
  const token = newToken();
  await write(db, async (manager) => {
    const current = await one<User>(manager, "SELECT * FROM users WHERE id=?", [
      user.id,
    ]);
    if (
      !current ||
      current.status !== "active" ||
      current.password_hash !== user.password_hash
    )
      throw new AppError("Invalid email or password.");
    await manager.query(
      "INSERT INTO sessions(id,user_id,token_digest,expires_at,last_seen_at) VALUES(?,?,?,?,?)",
      [uid(), user.id, tokenDigest(token), future(sessionSeconds), now()],
    );
    await manager.query(
      "UPDATE users SET last_login_at=?,updated_at=? WHERE id=?",
      [now(), now(), user.id],
    );
    await audit(manager, user.id, "auth.logged_in", "user", user.id);
  });
  return { token, user: viewer(user) };
}

export async function sessionUser(
  db: DataSource,
  token: string | undefined,
): Promise<Viewer | undefined> {
  if (!token || !tokenSchema.safeParse(token).success) return undefined;
  const user = await one<User>(
    db,
    "SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_digest=? AND s.revoked_at IS NULL AND s.expires_at>? AND u.status='active'",
    [tokenDigest(token), now()],
  );
  return user ? viewer(user) : undefined;
}

export async function logout(
  db: DataSource,
  token: string | undefined,
): Promise<void> {
  if (token)
    await db.query(
      "UPDATE sessions SET revoked_at=? WHERE token_digest=? AND revoked_at IS NULL",
      [now(), tokenDigest(token)],
    );
}

export async function acceptInvitation(
  db: DataSource,
  input: { token: string; name: string; password: string },
): Promise<void> {
  const token = tokenSchema.parse(input.token);
  const name = nameSchema.parse(input.name);
  await rateLimit(db, "invitation_accept", token, 10);
  if (
    !(await one(
      db,
      "SELECT id FROM user_invitations WHERE token_digest=? AND expires_at>? AND accepted_at IS NULL AND revoked_at IS NULL",
      [tokenDigest(token), now()],
    ))
  )
    throw new AppError(
      "This invitation is invalid or expired. Ask your Super Admin for a new invitation.",
    );
  const password = await hashPassword(input.password);
  await write(db, async (manager) => {
    const invitation = await one<{ id: string; user_id: string }>(
      manager,
      "SELECT i.* FROM user_invitations i JOIN users u ON u.id=i.user_id WHERE i.token_digest=? AND i.expires_at>? AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND u.status='invited'",
      [tokenDigest(token), now()],
    );
    if (!invitation)
      throw new AppError(
        "This invitation is invalid or expired. Ask your Super Admin for a new invitation.",
      );
    await manager.query(
      "UPDATE users SET password_hash=?,full_name=?,status='active',activated_at=?,updated_at=? WHERE id=?",
      [password, name, now(), now(), invitation.user_id],
    );
    await manager.query(
      "UPDATE user_invitations SET accepted_at=? WHERE id=?",
      [now(), invitation.id],
    );
    await manager.query(
      "UPDATE email_outbox SET status='cancelled',payload_json='{}',updated_at=? WHERE recipient_user_id=? AND template_key='invitation' AND status IN ('pending','failed')",
      [now(), invitation.user_id],
    );
    await audit(
      manager,
      invitation.user_id,
      "invitation.accepted",
      "user",
      invitation.user_id,
    );
  });
}

export async function requestPasswordReset(
  db: DataSource,
  rawEmail: string,
): Promise<void> {
  const email = emailSchema.parse(rawEmail);
  await rateLimit(db, "password_reset", email, 3, 60);
  await rateLimit(db, "password_reset_global", "all", 50, 60);
  const user = await db
    .getRepository(UserEntity)
    .findOneBy({ normalized_email: email, status: "active" });
  if (!user) return;
  const token = newToken();
  const expires = future(3600);
  await write(db, async (manager) => {
    await manager.query(
      "UPDATE password_reset_tokens SET revoked_at=? WHERE user_id=? AND used_at IS NULL AND revoked_at IS NULL",
      [now(), user.id],
    );
    await manager.query(
      "INSERT INTO password_reset_tokens(id,user_id,token_digest,expires_at) VALUES(?,?,?,?)",
      [uid(), user.id, tokenDigest(token), expires],
    );
    await queueEmail(manager, user.id, "password_reset", token, expires);
  });
}

export async function resetPassword(
  db: DataSource,
  input: { token: string; password: string },
): Promise<void> {
  const token = tokenSchema.parse(input.token);
  await rateLimit(db, "password_reset_accept", token, 10);
  if (
    !(await one(
      db,
      "SELECT id FROM password_reset_tokens WHERE token_digest=? AND expires_at>? AND used_at IS NULL AND revoked_at IS NULL",
      [tokenDigest(token), now()],
    ))
  )
    throw new AppError("This reset link is invalid or expired.");
  const password = await hashPassword(passwordSchema.parse(input.password));
  await write(db, async (manager) => {
    const reset = await one<{ id: string; user_id: string }>(
      manager,
      "SELECT r.* FROM password_reset_tokens r JOIN users u ON u.id=r.user_id WHERE r.token_digest=? AND r.expires_at>? AND r.used_at IS NULL AND r.revoked_at IS NULL AND u.status='active'",
      [tokenDigest(token), now()],
    );
    if (!reset) throw new AppError("This reset link is invalid or expired.");
    await manager.query(
      "UPDATE users SET password_hash=?,updated_at=? WHERE id=?",
      [password, now(), reset.user_id],
    );
    await manager.query(
      "UPDATE password_reset_tokens SET used_at=? WHERE id=?",
      [now(), reset.id],
    );
    await manager.query(
      "UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL",
      [now(), reset.user_id],
    );
    await manager.query(
      "UPDATE email_outbox SET status='cancelled',payload_json='{}',updated_at=? WHERE recipient_user_id=? AND template_key='password_reset' AND status IN ('pending','failed')",
      [now(), reset.user_id],
    );
    await audit(
      manager,
      reset.user_id,
      "auth.password_reset",
      "user",
      reset.user_id,
    );
  });
}
