import Link from "next/link";
import { requireUser } from "@/server/auth/session";
import { getDatabase } from "@/server/database/connection";
import { rows } from "@/server/database/queries";
import { searchOpportunities } from "@/server/opportunities/queries";
import { EmptyState, PageHeading } from "@/components/ui/display";

export default async function ReviewsPage() {
  const user = await requireUser(["super_admin", "admin"]);
  const db = await getDatabase();
  const review = await searchOpportunities(db, user.id, {
    relevance: "needs_review",
  });
  const duplicates = await rows<{
    a_id: string;
    a_title: string;
    b_id: string;
    b_title: string;
  }>(
    db,
    "SELECT a.id a_id,a.title a_title,b.id b_id,b.title b_title FROM opportunities a JOIN opportunities b ON a.id<b.id AND a.organization_id=b.organization_id AND lower(a.title)=lower(b.title) WHERE a.archived_at IS NULL AND b.archived_at IS NULL LIMIT 50",
  );
  return (
    <>
      <PageHeading
        title="Review queue"
        description="Resolve uncertain software scope and inspect possible duplicate opportunities. Manual decisions retain their author and reason."
      />
      <section className="panel">
        <h2>Relevance review ({review.total})</h2>
        {review.items.length ? (
          <ul className="divide-y divide-border">
            {review.items.map((o) => (
              <li className="py-4" key={o.id}>
                <Link className="font-semibold" href={`/opportunities/${o.id}`}>
                  {o.title}
                </Link>
                <p className="muted mt-1">{o.organization_name}</p>
                <p className="mt-2 text-sm">
                  Review the original source listing and use its relevance
                  controls to record a decision.
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No opportunities currently need review.</p>
        )}
        {review.total > 20 && (
          <Link href="/opportunities?relevance=needs_review">
            View all opportunities awaiting review
          </Link>
        )}
      </section>
      <section className="panel">
        <h2>Possible duplicate opportunities</h2>
        <p className="muted mb-5">
          Candidates share a title and authority. Similarity alone never merges
          records. The source-relationship controls on a detail page let you
          link or separate a listing with an audit reason.
        </p>
        {duplicates.length ? (
          <ul className="divide-y divide-border">
            {duplicates.map((d) => (
              <li className="py-3" key={`${d.a_id}:${d.b_id}`}>
                <Link href={`/opportunities/${d.a_id}`}>{d.a_title}</Link>
                <span className="mx-3 muted">compared with</span>
                <Link href={`/opportunities/${d.b_id}`}>{d.b_title}</Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="No duplicate candidates">
            Exact source identifiers are already deduplicated. Cross-source
            matches with strong procurement references are linked while
            retaining both original listings.
          </EmptyState>
        )}
      </section>
    </>
  );
}
