import Link from "next/link";
import { requireUser } from "@/server/auth/session";
import { getDatabase } from "@/server/database/connection";
import { rows } from "@/server/database/queries";
import { dateTime, humanize, PageHeading } from "@/components/ui/display";

interface Event {
  id: string;
  action: string;
  actor_name: string | null;
  entity_type: string;
  entity_id: string;
  request_id: string;
  safe_metadata_json: string;
  created_at: string;
}
export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser(["super_admin"]);
  const raw = await searchParams;
  const page = Math.max(1, Math.min(10000, Number(raw.page) || 1));
  const events = await rows<Event>(
    await getDatabase(),
    "SELECT a.*,u.full_name actor_name FROM audit_events a LEFT JOIN users u ON u.id=a.actor_user_id ORDER BY a.created_at DESC,a.rowid DESC LIMIT 51 OFFSET ?",
    [(Math.floor(page) - 1) * 50],
  );
  return (
    <>
      <PageHeading
        title="Audit history"
        description="An append-only application record of account changes, imports, source relationships, and privileged decisions. Secrets and request bodies are excluded."
      />
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Action</th>
              <th>Actor</th>
              <th>Time</th>
              <th>Context</th>
            </tr>
          </thead>
          <tbody>
            {events.slice(0, 50).map((e) => (
              <tr key={e.id}>
                <td>
                  {humanize(e.action.replaceAll(".", " "))}
                  <p>
                    {e.entity_type}: {e.entity_id}
                  </p>
                </td>
                <td>{e.actor_name || "System / CLI"}</td>
                <td>{dateTime(e.created_at)}</td>
                <td>
                  <details>
                    <summary>Safe event details</summary>
                    <p className="text-xs">Request: {e.request_id}</p>
                    <pre>
                      {JSON.stringify(
                        JSON.parse(e.safe_metadata_json),
                        null,
                        2,
                      )}
                    </pre>
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <nav className="pagination" aria-label="Audit pagination">
        {page > 1 && (
          <Link href={`/administration/audit?page=${page - 1}`}>Previous</Link>
        )}
        <span>Page {page}</span>
        {events.length > 50 && (
          <Link href={`/administration/audit?page=${page + 1}`}>Next</Link>
        )}
      </nav>
    </>
  );
}
