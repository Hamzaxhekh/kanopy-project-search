import Link from "next/link";
import { ZodError } from "zod";
import { requireUser } from "@/server/auth/session";
import { getDatabase } from "@/server/database/connection";
import {
  filterOptions,
  searchOpportunities,
} from "@/server/opportunities/queries";
import { OpportunityFiltersForm } from "@/components/opportunities/filters";
import {
  Badge,
  dateOnly,
  EmptyState,
  humanize,
  money,
  PageHeading,
} from "@/components/ui/display";
import { AppError } from "@/server/errors";

export default async function OpportunitiesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const db = await getDatabase();
  const raw = await searchParams;
  const input = Object.fromEntries(
    Object.entries(raw).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
  let invalid = false;
  let result;
  try {
    result = await searchOpportunities(db, user.id, input);
  } catch (error) {
    if (!(error instanceof ZodError) && !(error instanceof AppError))
      throw error;
    invalid = true;
    result = await searchOpportunities(db, user.id, {});
  }
  const options = await filterOptions(db, user.id);
  const pageLink = (page: number) => {
    const params = new URLSearchParams(input);
    params.set("page", String(page));
    return `/opportunities?${params}`;
  };
  return (
    <>
      <PageHeading
        title={
          result.filters.bookmarked ? "My bookmarks" : "Software opportunities"
        }
        description="Explore procurement notices from your configured government sources. Compare the source before deciding what to pursue."
      />
      {invalid && (
        <p role="alert" className="notice">
          Some filters were invalid. Showing the default view instead. Budget
          filters require a currency.
        </p>
      )}
      <OpportunityFiltersForm filters={result.filters} options={options} />
      <div className="results-heading">
        <h2>
          {result.total} {result.total === 1 ? "opportunity" : "opportunities"}
        </h2>
        <span className="muted text-sm">
          Collected from {options.sources.length} mock sources
        </span>
      </div>
      {!result.items.length ? (
        <EmptyState title="No matching opportunities">
          Try a different search or relevance filter. If the platform is new,
          ask an administrator to import the configured sources.
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Project & authority</th>
                <th scope="col">Deadline</th>
                <th scope="col">Budget</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {result.items.map((o) => (
                <tr key={o.id}>
                  <td>
                    <Link
                      className="title-link"
                      href={`/opportunities/${o.id}`}
                    >
                      {o.title}
                    </Link>
                    <p>{o.organization_name}</p>
                    <p>{o.category_names || "Category awaiting review"}</p>
                    <p>{o.source_names}</p>
                  </td>
                  <td className="whitespace-nowrap">
                    <strong>{dateOnly(o.deadline_at)}</strong>
                    {o.deadline_passed === 1 && (
                      <p>
                        <Badge tone="warning">Deadline passed</Badge>
                      </p>
                    )}
                    <p>{o.region || "Region not specified"}</p>
                  </td>
                  <td className="whitespace-nowrap">
                    {money(o.budget_min_minor, o.currency_code)}
                    {o.budget_max_minor !== o.budget_min_minor && (
                      <p>to {money(o.budget_max_minor, o.currency_code)}</p>
                    )}
                  </td>
                  <td>
                    <Badge
                      tone={
                        o.publication_status === "open" ? "positive" : "neutral"
                      }
                    >
                      {humanize(o.publication_status)}
                    </Badge>
                    <p>{humanize(o.stage)}</p>
                    {o.bookmarked === 1 && <p>Bookmarked</p>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <nav className="pagination" aria-label="Opportunity pagination">
        {result.filters.page > 1 && (
          <Link
            className="button secondary"
            href={pageLink(result.filters.page - 1)}
          >
            Previous
          </Link>
        )}
        <span className="muted">
          Page {result.filters.page} of {result.pages}
        </span>
        {result.filters.page < result.pages && (
          <Link
            className="button secondary"
            href={pageLink(result.filters.page + 1)}
          >
            Next
          </Link>
        )}
      </nav>
    </>
  );
}
