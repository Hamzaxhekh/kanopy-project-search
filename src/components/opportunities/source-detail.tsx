import { ActionForm } from "@/components/ui/action-form";
import { Badge, dateTime, humanize, money } from "@/components/ui/display";
import {
  moveListingAction,
  preferListingAction,
  reviewAction,
} from "@/app/actions/platform";
import type { opportunityDetails } from "@/server/opportunities/queries";

type SourceDetail = NonNullable<
  Awaited<ReturnType<typeof opportunityDetails>>
>["sources"][number];
export function SourceDetailPanel({
  source,
  opportunityId,
  selected,
  canManage,
  targets,
}: {
  source: SourceDetail;
  opportunityId: string;
  selected: boolean;
  canManage: boolean;
  targets: Array<{ id: string; title: string }>;
}) {
  const { listing, current, versions, attachments, decision } = source;
  return (
    <section className="panel source-section" id={`source-${listing.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2>{listing.source_name}</h2>
          <p className="muted">
            {listing.reference_number || listing.external_id}
          </p>
        </div>
        <Badge tone={selected ? "positive" : "neutral"}>
          {selected ? "Display source" : "Additional source"}
        </Badge>
      </div>
      <dl className="facts my-5">
        <div>
          <dt>Source deadline</dt>
          <dd>{dateTime(current.deadline_at)}</dd>
        </div>
        <div>
          <dt>Budget as listed</dt>
          <dd>
            {current.budget_raw ||
              money(current.budget_min_minor, current.currency_code)}
          </dd>
        </div>
        <div>
          <dt>Last checked</dt>
          <dd>{dateTime(listing.last_seen_at)}</dd>
        </div>
        <div>
          <dt>Source availability</dt>
          <dd>{humanize(listing.availability_status)}</dd>
        </div>
      </dl>
      <h3>{current.title}</h3>
      <p className="prose">{current.description_text}</p>
      <h3>Eligibility</h3>
      <p className="prose">
        {current.eligibility_text || "Not provided by this source."}
      </p>
      <h3>Submission instructions</h3>
      <p className="prose">
        {current.submission_instructions ||
          "Not provided by this source. Consult the original notice."}
      </p>
      <h3>Source documents</h3>
      {attachments.length ? (
        <ul className="list-inside list-disc">
          {attachments.map((a) => (
            <li key={a.id}>
              <a
                href={a.original_url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {a.title}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No documents listed.</p>
      )}
      {listing.canonical_url && (
        <p className="mt-5">
          <a
            href={listing.canonical_url}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open original notice (mock link)
          </a>
        </p>
      )}
      <div className="mt-5">
        <Badge
          tone={decision?.decision === "relevant" ? "positive" : "warning"}
        >
          {humanize(decision?.decision ?? "needs_review")}
        </Badge>
        <p className="mt-2 text-sm muted">
          {decision?.reason}{" "}
          {decision?.method === "manual" && "A manual decision is in effect."}
        </p>
      </div>
      <details>
        <summary>Source history ({versions.length} versions)</summary>
        <div className="mt-4 space-y-5">
          {versions.map((v) => (
            <details key={v.id}>
              <summary>
                Version {v.version_number}, captured {dateTime(v.captured_at)}
              </summary>
              <p className="my-3 muted">
                Changed fields:{" "}
                {(JSON.parse(v.changed_fields_json) as string[])
                  .map(humanize)
                  .join(", ")}
              </p>
              <p className="prose">{v.description_text}</p>
              <p className="mt-3">
                Deadline: {dateTime(v.deadline_at)}. Original value:{" "}
                {v.deadline_raw || "Not provided"}.
              </p>
              <p>
                Published: {v.published_date_raw || "Not provided"}. Timezone:{" "}
                {v.source_timezone || "Unknown"}.
              </p>
              <details>
                <summary>Original source record</summary>
                <pre className="mt-3">
                  {JSON.stringify(JSON.parse(v.raw_payload_json), null, 2)}
                </pre>
              </details>
            </details>
          ))}
        </div>
      </details>
      {canManage && (
        <details>
          <summary>Review relevance & source relationship</summary>
          <ActionForm action={reviewAction} submit="Save relevance decision">
            <input type="hidden" name="listingId" value={listing.id} />
            <label>
              Relevance
              <select
                name="decision"
                defaultValue={decision?.decision ?? "needs_review"}
              >
                <option value="relevant">Relevant</option>
                <option value="needs_review">Needs review</option>
                <option value="not_relevant">Not relevant</option>
                <option value="automatic">Return to automatic rules</option>
              </select>
            </label>
            <label>
              Reason
              <textarea name="reason" minLength={5} maxLength={2000} required />
            </label>
          </ActionForm>
          {!selected && (
            <ActionForm
              action={preferListingAction}
              submit="Use this as display source"
            >
              <input type="hidden" name="opportunityId" value={opportunityId} />
              <input type="hidden" name="listingId" value={listing.id} />
            </ActionForm>
          )}
          <ActionForm
            action={moveListingAction}
            submit="Reassign source listing"
            confirm="Move this listing? Company notes and workflow will remain on their original opportunity."
          >
            <input type="hidden" name="listingId" value={listing.id} />
            <label>
              Target opportunity
              <select name="targetOpportunityId">
                <option value="">Separate into a new opportunity</option>
                {targets
                  .filter((t) => t.id !== opportunityId)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Reason for changing relationship
              <textarea name="reason" minLength={5} maxLength={2000} required />
            </label>
          </ActionForm>
        </details>
      )}
    </section>
  );
}
