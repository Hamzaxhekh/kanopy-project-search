import type { DataSource } from "typeorm";
import type { Source } from "@/types/domain";
import { authorize } from "../auth/access";
import { audit, now, one, uid, write } from "../database/queries";
import { AppError } from "../errors";
import { logger } from "../logger";
import { readSource } from "./adapters";
import { recordSchema, type SourceBatch } from "./contracts";
import { persistRecord } from "./persist";

export interface ImportOptions {
  sourceId: string;
  actorId?: string;
  trigger: "manual" | "scheduled" | "cli";
}
export interface ImportResult {
  runId: string;
  created: number;
  updated: number;
  unchanged: number;
  rejected: number;
  status: string;
}

export async function importSource(
  db: DataSource,
  options: ImportOptions,
  testBatch?: SourceBatch,
): Promise<ImportResult> {
  if (options.actorId)
    await authorize(db, options.actorId, ["super_admin", "admin"]);
  else if (options.trigger === "manual")
    throw new AppError("Authentication required.", "FORBIDDEN");
  const owner = uid();
  const leaseKey = `source:${options.sourceId}`;
  const runId = uid();
  const source = await write(db, async (manager) => {
    const source = await one<Source>(
      manager,
      "SELECT * FROM sources WHERE id=?",
      [options.sourceId],
    );
    if (!source || !source.enabled)
      throw new AppError("Source is missing or disabled.");
    const lease = await one<{ owner_id: string; lease_expires_at: string }>(
      manager,
      "SELECT * FROM job_leases WHERE key=?",
      [leaseKey],
    );
    if (lease && lease.lease_expires_at > now())
      throw new AppError("An import is already running for this source.");
    const expiry = new Date(Date.now() + 300000).toISOString();
    await manager.query(
      "INSERT INTO job_leases(key,owner_id,lease_expires_at,heartbeat_at) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET owner_id=excluded.owner_id,lease_expires_at=excluded.lease_expires_at,heartbeat_at=excluded.heartbeat_at,updated_at=excluded.heartbeat_at",
      [leaseKey, owner, expiry, now()],
    );
    await manager.query(
      "UPDATE ingestion_runs SET status='failed',safe_error_code='WORKER_INTERRUPTED',finished_at=? WHERE source_id=? AND status='running'",
      [now(), source.id],
    );
    await manager.query(
      "INSERT INTO ingestion_runs(id,source_id,trigger_type,triggered_by_user_id,status,started_at,heartbeat_at) VALUES(?,?,?,?,'running',?,?)",
      [
        runId,
        source.id,
        options.trigger,
        options.actorId ?? null,
        now(),
        now(),
      ],
    );
    await manager.query(
      "UPDATE sources SET last_attempt_at=?,updated_at=? WHERE id=?",
      [now(), now(), source.id],
    );
    await audit(
      manager,
      options.actorId ?? null,
      "source.import_started",
      "source",
      source.id,
      { runId },
    );
    return source;
  });
  const result: ImportResult = {
    runId,
    created: 0,
    updated: 0,
    unchanged: 0,
    rejected: 0,
    status: "running",
  };
  try {
    const batch = testBatch ?? readSource(source.key);
    if (batch.records.length > 10000)
      throw new AppError("The source batch exceeds the supported import size.");
    await db.query(
      "UPDATE ingestion_runs SET snapshot_kind=?,snapshot_complete=?,fetched_count=? WHERE id=?",
      [batch.snapshotKind, Number(batch.complete), batch.records.length, runId],
    );
    const seen = new Set<string>();
    for (const [index, item] of batch.records.entries()) {
      const parsed = recordSchema.safeParse(item.normalized);
      const duplicate = parsed.success && seen.has(parsed.data.externalId);
      if (!parsed.success || duplicate) {
        result.rejected++;
        await db.query(
          "INSERT INTO ingestion_items(id,run_id,item_index,external_id,outcome,safe_error_code,raw_payload_json) VALUES(?,?,?,?,'rejected',?,?)",
          [
            uid(),
            runId,
            index,
            parsed.success ? parsed.data.externalId : null,
            duplicate ? "DUPLICATE_EXTERNAL_ID" : "INVALID_RECORD",
            JSON.stringify(item.raw) ?? "null",
          ],
        );
        continue;
      }
      seen.add(parsed.data.externalId);
      const outcome = await write(db, async (manager) => {
        const lease = await one<{ owner_id: string }>(
          manager,
          "SELECT owner_id FROM job_leases WHERE key=?",
          [leaseKey],
        );
        if (lease?.owner_id !== owner)
          throw new AppError("The source import lease was lost.");
        await manager.query(
          "UPDATE job_leases SET heartbeat_at=?,lease_expires_at=? WHERE key=? AND owner_id=?",
          [now(), new Date(Date.now() + 300000).toISOString(), leaseKey, owner],
        );
        await manager.query(
          "UPDATE ingestion_runs SET heartbeat_at=? WHERE id=?",
          [now(), runId],
        );
        return persistRecord(
          manager,
          source.id,
          runId,
          index,
          parsed.data,
          item.raw,
        );
      });
      result[outcome]++;
    }
    result.status =
      result.rejected || !batch.complete ? "partial" : "succeeded";
    await write(db, async (manager) => {
      if (
        batch.snapshotKind === "full" &&
        batch.complete &&
        result.rejected === 0
      ) {
        await manager.query(
          "UPDATE source_listings SET availability_status='missing',missing_since_at=COALESCE(missing_since_at,?),consecutive_missing_runs=consecutive_missing_runs+1,updated_at=? WHERE source_id=? AND last_seen_run_id<>? AND availability_status<>'withdrawn'",
          [now(), now(), source.id, runId],
        );
      }
      await manager.query(
        "UPDATE ingestion_runs SET status=?,created_count=?,updated_count=?,unchanged_count=?,rejected_count=?,finished_at=?,heartbeat_at=? WHERE id=?",
        [
          result.status,
          result.created,
          result.updated,
          result.unchanged,
          result.rejected,
          now(),
          now(),
          runId,
        ],
      );
      if (result.status === "succeeded")
        await manager.query(
          "UPDATE sources SET last_success_at=?,updated_at=? WHERE id=?",
          [now(), now(), source.id],
        );
      await audit(
        manager,
        options.actorId ?? null,
        "source.import_finished",
        "source",
        source.id,
        { ...result },
      );
    });
    return result;
  } catch (error) {
    await db.query(
      "UPDATE ingestion_runs SET status='failed',safe_error_code='IMPORT_FAILED',finished_at=? WHERE id=?",
      [now(), runId],
    );
    logger.error("source.import_failed", { runId });
    if (error instanceof AppError) throw error;
    throw new AppError(
      "The import failed. Existing listings were retained; inspect the import history.",
      "IMPORT_FAILED",
    );
  } finally {
    await db.query("DELETE FROM job_leases WHERE key=? AND owner_id=?", [
      leaseKey,
      owner,
    ]);
  }
}
