import { randomUUID } from "node:crypto";
import type { DataSource, EntityManager } from "typeorm";

export type Database = Pick<EntityManager, "query">;
export const now = () => new Date().toISOString();
export const uid = () => randomUUID();

export async function rows<T>(
  db: Database,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  return db.query(sql, params) as Promise<T[]>;
}

export async function one<T>(
  db: Database,
  sql: string,
  params: unknown[] = [],
): Promise<T | undefined> {
  return (await rows<T>(db, sql, params))[0];
}

const queues = new WeakMap<DataSource, Promise<unknown>>();

export function write<T>(
  db: DataSource,
  operation: (manager: EntityManager) => Promise<T>,
): Promise<T> {
  const previous = queues.get(db) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(async () => {
      const runner = db.createQueryRunner();
      await runner.connect();
      try {
        await runner.query("BEGIN IMMEDIATE");
        try {
          const result = await operation(runner.manager);
          await runner.query("COMMIT");
          return result;
        } catch (error) {
          await runner.query("ROLLBACK");
          throw error;
        }
      } finally {
        await runner.release();
      }
    });
  queues.set(db, next);
  return next;
}

export async function audit(
  db: Database,
  actorId: string | null,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  await db.query(
    "INSERT INTO audit_events(id,actor_user_id,action,entity_type,entity_id,request_id,safe_metadata_json) VALUES(?,?,?,?,?,?,?)",
    [
      uid(),
      actorId,
      action,
      entityType,
      entityId,
      uid(),
      JSON.stringify(metadata),
    ],
  );
}

export async function activity(
  db: Database,
  opportunityId: string,
  actorId: string | null,
  event: string,
  details: Record<string, unknown> = {},
): Promise<void> {
  await db.query(
    "INSERT INTO opportunity_activity(id,opportunity_id,actor_user_id,event_type,details_json) VALUES(?,?,?,?,?)",
    [uid(), opportunityId, actorId, event, JSON.stringify(details)],
  );
}
