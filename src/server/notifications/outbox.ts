import { sealData, unsealData } from "iron-session";
import nodemailer from "nodemailer";
import type { DataSource } from "typeorm";
import { appOrigin, deliverySecret } from "../config/security";
import { now, one, uid, write, type Database } from "../database/queries";
import { logger } from "../logger";

interface Delivery {
  token: string;
  expiresAt: string;
}
interface OutboxItem {
  id: string;
  recipient_user_id: string;
  email: string;
  template_key: "invitation" | "password_reset";
  payload_json: string;
  attempt_count: number;
}

export async function queueEmail(
  db: Database,
  userId: string,
  template: OutboxItem["template_key"],
  token: string,
  expiresAt: string,
): Promise<void> {
  appOrigin();
  const sealed = await sealData({ token, expiresAt } satisfies Delivery, {
    password: deliverySecret(),
    ttl: Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000),
  });
  await db.query(
    "UPDATE email_outbox SET status='cancelled',payload_json='{}',updated_at=? WHERE recipient_user_id=? AND template_key=? AND status IN ('pending','failed')",
    [now(), userId, template],
  );
  await db.query(
    "INSERT INTO email_outbox(id,recipient_user_id,template_key,payload_json,next_attempt_at) VALUES(?,?,?,?,?)",
    [uid(), userId, template, JSON.stringify({ sealed }), now()],
  );
}

export function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM);
}

export async function deliverEmails(
  db: DataSource,
  limit = 10,
): Promise<{ sent: number; failed: number; configured: boolean }> {
  if (!smtpConfigured()) return { sent: 0, failed: 0, configured: false };
  const origin = appOrigin();
  const secret = deliverySecret();
  const port = Number(process.env.SMTP_PORT ?? 587);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
      : undefined,
    connectionTimeout: 10000,
    socketTimeout: 15000,
  });
  let sent = 0;
  let failed = 0;
  try {
    for (let index = 0; index < limit; index++) {
      const item = await write(db, async (manager) => {
        const selected = await one<OutboxItem>(
          manager,
          "SELECT e.*,u.email FROM email_outbox e JOIN users u ON u.id=e.recipient_user_id WHERE ((e.status='pending' AND e.next_attempt_at<=?) OR (e.status='sending' AND e.locked_until<?)) AND e.attempt_count<5 ORDER BY e.created_at LIMIT 1",
          [now(), now()],
        );
        if (selected)
          await manager.query(
            "UPDATE email_outbox SET status='sending',attempt_count=attempt_count+1,locked_until=?,updated_at=? WHERE id=?",
            [new Date(Date.now() + 120000).toISOString(), now(), selected.id],
          );
        return selected;
      });
      if (!item) break;
      try {
        const { sealed } = JSON.parse(item.payload_json) as { sealed: string };
        const payload = await unsealData<Delivery>(sealed, {
          password: secret,
        });
        if (!payload.token || Date.parse(payload.expiresAt) <= Date.now()) {
          await db.query(
            "UPDATE email_outbox SET status='cancelled',payload_json='{}',safe_error_code='TOKEN_EXPIRED',updated_at=? WHERE id=?",
            [now(), item.id],
          );
          continue;
        }
        const isInvite = item.template_key === "invitation";
        const link = `${origin}/${isInvite ? "accept-invitation" : "reset-password"}#token=${payload.token}`;
        const result = await transport.sendMail({
          from: process.env.SMTP_FROM,
          to: item.email,
          messageId: `<${item.id}@${new URL(origin).hostname}>`,
          subject: isInvite
            ? "Your invitation to Procurement Desk"
            : "Reset your Procurement Desk password",
          text: `${isInvite ? "You have been invited to your company's Procurement Desk." : "A password reset was requested for your account."}\n\n${link}\n\nThis link expires at ${payload.expiresAt}. If you did not expect this email, ignore it.`,
        });
        await db.query(
          "UPDATE email_outbox SET status='sent',payload_json='{}',provider_message_id=?,sent_at=?,locked_until=NULL,updated_at=? WHERE id=?",
          [result.messageId, now(), now(), item.id],
        );
        sent++;
      } catch {
        failed++;
        await db.query(
          "UPDATE email_outbox SET status=?,safe_error_code='DELIVERY_FAILED',next_attempt_at=?,locked_until=NULL,updated_at=? WHERE id=?",
          [
            item.attempt_count + 1 >= 5 ? "failed" : "pending",
            new Date(
              Date.now() + 60000 * 2 ** item.attempt_count,
            ).toISOString(),
            now(),
            item.id,
          ],
        );
        logger.error("email.delivery_failed", { outboxId: item.id });
      }
    }
  } finally {
    transport.close();
  }
  return { sent, failed, configured: true };
}
