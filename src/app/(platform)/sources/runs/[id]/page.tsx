import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/server/auth/session";
import { getDatabase } from "@/server/database/connection";
import { one, rows } from "@/server/database/queries";
import { Badge, dateTime, PageHeading } from "@/components/ui/display";

interface Run {
  id: string;
  source_name: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  snapshot_complete: number;
  snapshot_kind: string;
  fetched_count: number;
  rejected_count: number;
  safe_error_code: string | null;
}
interface Item {
  id: string;
  item_index: number;
  external_id: string | null;
  outcome: string;
  safe_error_code: string | null;
  raw_payload_json: string;
  opportunity_id: string | null;
}
export default async function ImportRunPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireUser(["super_admin", "admin"]);
  const db = await getDatabase();
  const { id } = await params;
  const run = await one<Run>(
    db,
    "SELECT r.*,s.name source_name FROM ingestion_runs r JOIN sources s ON s.id=r.source_id WHERE r.id=?",
    [id],
  );
  if (!run) notFound();
  const items = await rows<Item>(
    db,
    "SELECT i.*,l.opportunity_id FROM ingestion_items i LEFT JOIN source_listings l ON l.id=i.source_listing_id WHERE i.run_id=? ORDER BY i.item_index LIMIT 500",
    [id],
  );
  return (
    <>
      <Link className="mb-6 inline-block" href="/sources">
        Back to sources
      </Link>
      <PageHeading title={run.source_name} description={`Import ${id}`} />
      <section className="panel">
        <Badge tone={run.status === "succeeded" ? "positive" : "warning"}>
          {run.status}
        </Badge>
        <dl className="facts mt-5">
          <div>
            <dt>Started</dt>
            <dd>{dateTime(run.started_at)}</dd>
          </div>
          <div>
            <dt>Finished</dt>
            <dd>{dateTime(run.finished_at)}</dd>
          </div>
          <div>
            <dt>Snapshot</dt>
            <dd>
              {run.snapshot_kind || "Unknown"},{" "}
              {run.snapshot_complete ? "complete" : "incomplete"}
            </dd>
          </div>
          <div>
            <dt>Fetched / rejected</dt>
            <dd>
              {run.fetched_count} / {run.rejected_count}
            </dd>
          </div>
        </dl>
        {run.safe_error_code && <p className="notice">{run.safe_error_code}</p>}
      </section>
      <section className="panel">
        <h2>Record outcomes</h2>
        <p className="muted mb-5">
          Up to 500 records. Rejected records are quarantined and never appear
          as opportunities.
        </p>
        <ul className="divide-y divide-border">
          {items.map((item) => (
            <li className="py-4" key={item.id}>
              <div className="flex flex-wrap justify-between gap-3">
                <strong>
                  Record {item.item_index + 1}:{" "}
                  {item.external_id || "Unknown identifier"}
                </strong>
                <Badge
                  tone={item.outcome === "rejected" ? "warning" : "neutral"}
                >
                  {item.outcome}
                </Badge>
              </div>
              {item.safe_error_code && (
                <p className="mt-2 muted">{item.safe_error_code}</p>
              )}
              {item.opportunity_id && (
                <Link href={`/opportunities/${item.opportunity_id}`}>
                  View opportunity
                </Link>
              )}
              <details className="mt-3">
                <summary>Original record</summary>
                <pre className="mt-3">
                  {JSON.stringify(JSON.parse(item.raw_payload_json), null, 2)}
                </pre>
              </details>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
