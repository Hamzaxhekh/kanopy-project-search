import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/server/auth/session";
import { getDatabase } from "@/server/database/connection";
import {
  filterOptions,
  opportunityDetails,
} from "@/server/opportunities/queries";
import { rows } from "@/server/database/queries";
import { canManage } from "@/config/permissions";
import { stages } from "@/types/domain";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, dateTime, humanize, money } from "@/components/ui/display";
import { SourceDetailPanel } from "@/components/opportunities/source-detail";
import {
  bookmarkAction,
  noteAction,
  workflowAction,
} from "@/app/actions/platform";

export default async function OpportunityPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  const db = await getDatabase();
  const { id } = await params;
  const data = await opportunityDetails(db, user.id, id);
  if (!data) notFound();
  const { opportunity: o, sources, notes, activity } = data;
  const manage = canManage(user.role);
  const options = await filterOptions(db, user.id);
  const targets = manage
    ? await rows<{ id: string; title: string }>(
        db,
        "SELECT id,title FROM opportunities WHERE archived_at IS NULL ORDER BY title LIMIT 200",
      )
    : [];
  const deadlineConflict =
    new Set(sources.map((s) => s.current.deadline_at).filter(Boolean)).size > 1;
  const budgetConflict =
    new Set(
      sources.map(
        (s) =>
          `${s.current.currency_code}:${s.current.budget_min_minor}:${s.current.budget_max_minor}`,
      ),
    ).size > 1;
  return (
    <>
      <Link className="mb-6 inline-block text-sm" href="/opportunities">
        Back to opportunities
      </Link>
      <header className="page-heading">
        <div>
          <div className="mb-3 flex gap-2">
            <Badge
              tone={o.publication_status === "open" ? "positive" : "neutral"}
            >
              {humanize(o.publication_status)}
            </Badge>
            <Badge>{humanize(o.relevance_status)}</Badge>
          </div>
          <h1>{o.title}</h1>
          <p>{o.organization_name}</p>
        </div>
        <ActionForm
          action={bookmarkAction}
          submit={o.bookmarked ? "Remove bookmark" : "Bookmark opportunity"}
        >
          <input type="hidden" name="opportunityId" value={id} />
        </ActionForm>
      </header>
      {(deadlineConflict || budgetConflict) && (
        <p className="notice" role="status">
          <strong>Sources disagree.</strong>{" "}
          {deadlineConflict && "Different deadlines are listed. "}
          {budgetConflict && "Budget values differ or are missing. "}The
          overview uses the labeled display source. Compare every source below
          before taking action.
        </p>
      )}
      {!sources.length && (
        <p className="notice">
          This opportunity no longer has source listings and has been archived.
          Its internal notes and activity are retained.
        </p>
      )}
      <div className="detail-layout">
        <div>
          <section className="panel">
            <h2>Opportunity overview</h2>
            <dl className="facts">
              <div>
                <dt>Submission deadline</dt>
                <dd>{dateTime(o.deadline_at)}</dd>
              </div>
              <div>
                <dt>Estimated budget</dt>
                <dd>
                  {money(o.budget_min_minor, o.currency_code)}
                  {o.budget_max_minor !== o.budget_min_minor &&
                    ` to ${money(o.budget_max_minor, o.currency_code)}`}
                </dd>
              </div>
              <div>
                <dt>Procurement type</dt>
                <dd>{o.procurement_type || "Not specified"}</dd>
              </div>
              <div>
                <dt>Location</dt>
                <dd>
                  {o.region || "Not specified"} (demonstration jurisdiction)
                </dd>
              </div>
              <div>
                <dt>Published</dt>
                <dd>{dateTime(o.published_at)}</dd>
              </div>
              <div>
                <dt>First discovered</dt>
                <dd>{dateTime(o.first_seen_at)}</dd>
              </div>
              <div>
                <dt>Last observed in source</dt>
                <dd>{dateTime(o.last_seen_at)}</dd>
              </div>
              <div>
                <dt>Software categories</dt>
                <dd>{o.category_names || "Awaiting classification"}</dd>
              </div>
            </dl>
            {o.deadline_passed === 1 && (
              <p className="notice">
                The listed deadline has passed. This does not prove the
                authority has formally closed the procurement.
              </p>
            )}
            <p className="mt-5 muted text-sm">
              Overview fields come from{" "}
              {sources.find((s) => s.listing.id === o.display_listing_id)
                ?.listing.source_name ?? "a retained source snapshot"}
              .
            </p>
          </section>
          <h2 className="mt-8 mb-4">Original source listings</h2>
          {sources.map((source) => (
            <SourceDetailPanel
              key={source.listing.id}
              source={source}
              opportunityId={id}
              selected={source.listing.id === o.display_listing_id}
              canManage={manage}
              targets={targets}
            />
          ))}
          <section className="panel mt-6">
            <h2>Company notes</h2>
            <p className="muted mb-5">
              Visible to your company only. These are not part of the government
              notice.
            </p>
            <ActionForm action={noteAction} submit="Add note">
              <input type="hidden" name="opportunityId" value={id} />
              <label>
                Your note
                <textarea name="body" required maxLength={10000} />
              </label>
            </ActionForm>
            <ul className="mt-5 divide-y divide-border">
              {notes.map((n) => (
                <li className="py-5" key={n.id}>
                  <div className="flex flex-wrap justify-between gap-2">
                    <strong>{n.author_name}</strong>
                    <span className="muted text-xs">
                      {dateTime(n.created_at)}
                      {n.edited_at && " (edited)"}
                    </span>
                  </div>
                  <p className="prose my-3">{n.body}</p>
                  {n.author_user_id === user.id && (
                    <details>
                      <summary>Edit note</summary>
                      <ActionForm
                        className="mt-3"
                        action={noteAction}
                        submit="Save edited note"
                      >
                        <input type="hidden" name="opportunityId" value={id} />
                        <input type="hidden" name="noteId" value={n.id} />
                        <label>
                          Note text
                          <textarea
                            name="body"
                            defaultValue={n.body}
                            required
                            maxLength={10000}
                          />
                        </label>
                      </ActionForm>
                    </details>
                  )}
                  {(n.author_user_id === user.id || manage) && (
                    <ActionForm
                      className="mt-3"
                      action={noteAction}
                      submit="Remove note"
                      confirm="Remove this company note?"
                    >
                      <input type="hidden" name="opportunityId" value={id} />
                      <input type="hidden" name="noteId" value={n.id} />
                      <input type="hidden" name="remove" value="1" />
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
            {!notes.length && (
              <p className="mt-5 muted">
                No notes yet. Add the first review observation.
              </p>
            )}
          </section>
        </div>
        <aside>
          <section className="panel">
            <h2>Company workflow</h2>
            {manage ? (
              <ActionForm action={workflowAction} submit="Save workflow">
                <input type="hidden" name="opportunityId" value={id} />
                <label>
                  Stage
                  <select name="stage" defaultValue={o.stage}>
                    {stages.map((s) => (
                      <option key={s} value={s}>
                        {humanize(s)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Priority
                  <select name="priority" defaultValue={o.priority}>
                    {["low", "normal", "high"].map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Assigned to
                  <select
                    name="assignedTo"
                    defaultValue={o.assigned_to_user_id ?? ""}
                  >
                    <option value="">Unassigned</option>
                    {options.users.map((u) => (
                      <option value={u.id} key={u.id}>
                        {u.full_name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Next action (UTC)
                  <input
                    name="nextAction"
                    type="datetime-local"
                    defaultValue={o.next_action_at?.slice(0, 16) ?? ""}
                  />
                </label>
                <label>
                  Decision reason
                  <textarea
                    name="reason"
                    defaultValue={o.decision_reason ?? ""}
                    maxLength={2000}
                  />
                </label>
              </ActionForm>
            ) : (
              <dl className="space-y-3">
                <div>
                  <dt className="muted">Stage</dt>
                  <dd>{humanize(o.stage)}</dd>
                </div>
                <div>
                  <dt className="muted">Assigned to</dt>
                  <dd>{o.assigned_name || "Unassigned"}</dd>
                </div>
                <div>
                  <dt className="muted">Priority</dt>
                  <dd>{o.priority}</dd>
                </div>
                <div>
                  <dt className="muted">Next action</dt>
                  <dd>{dateTime(o.next_action_at)}</dd>
                </div>
                {o.decision_reason && (
                  <div>
                    <dt className="muted">Decision reason</dt>
                    <dd>{o.decision_reason}</dd>
                  </div>
                )}
              </dl>
            )}
          </section>
          <section className="panel">
            <h2>Activity</h2>
            <p className="muted text-xs">Latest 100 events</p>
            <ol className="timeline">
              {activity.map((a) => (
                <li key={a.id}>
                  <p className="text-sm font-medium">
                    {humanize(a.event_type.replaceAll(".", " "))}
                  </p>
                  <p className="muted text-xs">
                    {a.actor_name || "Source importer"}
                  </p>
                  <time dateTime={a.created_at}>{dateTime(a.created_at)}</time>
                  <details className="text-xs mt-1">
                    <summary>Details</summary>
                    <pre>
                      {JSON.stringify(JSON.parse(a.details_json), null, 2)}
                    </pre>
                  </details>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </>
  );
}
