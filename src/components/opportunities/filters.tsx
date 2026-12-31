import Link from "next/link";
import type {
  filterOptions,
  OpportunityFilters,
} from "@/server/opportunities/queries";
import { humanize } from "@/components/ui/display";
import { stages } from "@/types/domain";

type Options = Awaited<ReturnType<typeof filterOptions>>;
export function OpportunityFiltersForm({
  filters: f,
  options,
}: {
  filters: OpportunityFilters;
  options: Options;
}) {
  return (
    <form className="panel" action="/opportunities" method="get">
      <div className="filter-bar">
        <label>
          Search opportunities
          <input
            type="search"
            name="q"
            placeholder="Title, scope or reference number"
            defaultValue={f.q}
            maxLength={200}
          />
        </label>
        <label>
          Relevance
          <select name="relevance" defaultValue={f.relevance}>
            <option value="relevant">Software relevant</option>
            <option value="needs_review">Needs review</option>
            <option value="not_relevant">Not relevant</option>
            <option value="all">All collected listings</option>
          </select>
        </label>
        <label>
          Source
          <select name="source" defaultValue={f.source}>
            <option value="">All sources</option>
            {options.sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Sort by
          <select name="sort" defaultValue={f.sort}>
            <option value="deadline">Nearest deadline</option>
            <option value="newest">Recently discovered</option>
            <option value="title">Title</option>
          </select>
        </label>
        <button className="button" type="submit">
          Apply filters
        </button>
      </div>
      <details className="filter-more">
        <summary>More filters</summary>
        <div className="filter-grid">
          <label>
            Category
            <select name="category" defaultValue={f.category}>
              <option value="">All software categories</option>
              {options.categories.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Government status
            <select name="status" defaultValue={f.status}>
              <option value="">All statuses</option>
              {["open", "closed", "cancelled", "awarded", "unknown"].map(
                (s) => (
                  <option key={s} value={s}>
                    {humanize(s)}
                  </option>
                ),
              )}
            </select>
          </label>
          <label>
            Authority
            <select name="organization" defaultValue={f.organization}>
              <option value="">All authorities</option>
              {options.organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Region
            <select name="region" defaultValue={f.region}>
              <option value="">All regions</option>
              {options.regions.map((r) => (
                <option key={r.region}>{r.region}</option>
              ))}
            </select>
          </label>
          <label>
            Internal stage
            <select name="stage" defaultValue={f.stage}>
              <option value="">All stages</option>
              {stages.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Assigned to
            <select name="assigned" defaultValue={f.assigned}>
              <option value="">Anyone</option>
              <option value="me">Assigned to me</option>
              {options.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Deadline from
            <input
              type="date"
              name="deadlineFrom"
              defaultValue={f.deadlineFrom}
            />
          </label>
          <label>
            Deadline to
            <input type="date" name="deadlineTo" defaultValue={f.deadlineTo} />
          </label>
          <label>
            Currency
            <select name="currency" defaultValue={f.currency}>
              <option value="">Any currency</option>
              <option value="USD">USD</option>
              <option value="GBP">GBP</option>
              <option value="EUR">EUR</option>
              <option value="PKR">PKR</option>
            </select>
          </label>
          <label>
            Minimum budget
            <input
              type="number"
              name="budgetMin"
              min="0"
              step="0.01"
              defaultValue={f.budgetMin}
              placeholder="In selected currency"
            />
          </label>
          <label>
            Maximum budget
            <input
              type="number"
              name="budgetMax"
              min="0"
              step="0.01"
              defaultValue={f.budgetMax}
              placeholder="In selected currency"
            />
          </label>
          <label>
            Bookmarks
            <select name="bookmarked" defaultValue={f.bookmarked}>
              <option value="">All opportunities</option>
              <option value="1">My bookmarks only</option>
            </select>
          </label>
        </div>
      </details>
      <Link className="mt-4 inline-block text-sm" href="/opportunities">
        Clear filters
      </Link>
    </form>
  );
}
