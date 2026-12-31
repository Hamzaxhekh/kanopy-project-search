import Link from "next/link";
import { requireUser } from "@/server/auth/session";
import { getDatabase } from "@/server/database/connection";
import { rows } from "@/server/database/queries";
import type { Source } from "@/types/domain";
import { canManage } from "@/config/permissions";
import {
  Badge,
  dateTime,
  EmptyState,
  PageHeading,
} from "@/components/ui/display";
import { ActionForm } from "@/components/ui/action-form";
import { importAction, sourceAction } from "@/app/actions/platform";

interface Run {
  id: string;
  source_name: string;
  status: string;
  created_count: number;
  updated_count: number;
  rejected_count: number;
  started_at: string;
}
export default async function SourcesPage() {
  const user = await requireUser();
  const db = await getDatabase();
  const sources = await rows<
    Source & {
      listing_count: number;
      last_status: string | null;
      stale: number;
    }
  >(
    db,
    "SELECT s.*,CASE WHEN s.last_success_at IS NULL OR julianday(s.last_success_at)<julianday('now')-(s.schedule_minutes*2.0/1440) THEN 1 ELSE 0 END stale,(SELECT count(*) FROM source_listings l WHERE l.source_id=s.id) listing_count,(SELECT status FROM ingestion_runs r WHERE r.source_id=s.id ORDER BY created_at DESC,rowid DESC LIMIT 1) last_status FROM sources s ORDER BY s.name",
  );
  const runs = canManage(user.role)
    ? await rows<Run>(
        db,
        "SELECT r.*,s.name source_name FROM ingestion_runs r JOIN sources s ON s.id=r.source_id ORDER BY r.created_at DESC,r.rowid DESC LIMIT 50",
      )
    : [];
  return (
    <>
      <PageHeading
        title="Government sources"
        description="Each mock source has its own format and adapter. Imports preserve original records and track amendments without overwriting history."
      />
      {!sources.length && (
        <EmptyState title="No sources initialized">
          Run the platform seed command to register the three JSON mock sources.
        </EmptyState>
      )}
      <div className="space-y-5">
        {sources.map((s) => (
          <section className="panel" key={s.id}>
            <div className="flex flex-wrap justify-between gap-3">
              <h2>{s.name}</h2>
              <Badge tone={s.enabled ? "positive" : "neutral"}>
                {s.enabled ? "Enabled" : "Disabled"}
              </Badge>
            </div>
            <dl className="facts mb-5">
              <div>
                <dt>Collected source listings</dt>
                <dd>{s.listing_count}</dd>
              </div>
              <div>
                <dt>Last complete success</dt>
                <dd>{dateTime(s.last_success_at)}</dd>
              </div>
              <div>
                <dt>Last attempt</dt>
                <dd>{dateTime(s.last_attempt_at)}</dd>
              </div>
              <div>
                <dt>Latest run</dt>
                <dd>{s.last_status || "Not imported"}</dd>
              </div>
            </dl>
            {s.last_attempt_at && s.stale === 1 && (
              <p className="notice">
                No recent complete import. A partial run may contain valid
                listings; inspect its rejected records before treating coverage
                as complete.
              </p>
            )}
            {canManage(user.role) && s.enabled === 1 && (
              <ActionForm
                action={importAction}
                submit="Import this JSON source"
              >
                <input type="hidden" name="sourceId" value={s.id} />
              </ActionForm>
            )}
            {user.role === "super_admin" && (
              <details className="mt-5">
                <summary>Source configuration</summary>
                <ActionForm
                  className="mt-4 inline"
                  action={sourceAction}
                  submit="Save source"
                >
                  <input type="hidden" name="sourceId" value={s.id} />
                  <label>
                    Importing
                    <select name="enabled" defaultValue={String(s.enabled)}>
                      <option value="1">Enabled</option>
                      <option value="0">Disabled</option>
                    </select>
                  </label>
                  <label>
                    Schedule (minutes)
                    <input
                      name="scheduleMinutes"
                      type="number"
                      min={5}
                      max={10080}
                      defaultValue={s.schedule_minutes}
                      required
                    />
                  </label>
                </ActionForm>
                <p className="muted mt-3 text-sm">
                  Schedules require the worker process. Source adapters are
                  allowlisted in application code.
                </p>
              </details>
            )}
          </section>
        ))}
      </div>
      {canManage(user.role) && (
        <section className="mt-8">
          <PageHeading
            title="Import history"
            description="Latest 50 runs. The national mock intentionally includes one malformed record to exercise quarantine."
          />
          {runs.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Source</th>
                    <th>Result</th>
                    <th>Created / updated</th>
                    <th>Rejected</th>
                    <th>Started</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <Link href={`/sources/runs/${r.id}`}>
                          {r.source_name}
                        </Link>
                      </td>
                      <td>
                        <Badge
                          tone={
                            r.status === "succeeded" ? "positive" : "warning"
                          }
                        >
                          {r.status}
                        </Badge>
                      </td>
                      <td>
                        {r.created_count} / {r.updated_count}
                      </td>
                      <td>{r.rejected_count}</td>
                      <td>{dateTime(r.started_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No imports yet">
              Import a source above or use the source import CLI command.
            </EmptyState>
          )}
        </section>
      )}
    </>
  );
}
