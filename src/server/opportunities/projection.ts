import type { ListingVersion, Relevance } from "@/types/domain";
import { now, one, rows, type Database } from "../database/queries";
import type { NormalizedRecord } from "../ingestion/contracts";

export async function rebuildOpportunity(
  db: Database,
  opportunityId: string,
): Promise<void> {
  const opportunity = await one<{
    preferred_listing_id: string | null;
    display_listing_id: string | null;
  }>(
    db,
    "SELECT preferred_listing_id,display_listing_id FROM opportunities WHERE id=?",
    [opportunityId],
  );
  if (!opportunity) return;
  const versions = await rows<
    ListingVersion & { listing_id: string; organization_id: string }
  >(
    db,
    "SELECT v.*,l.id listing_id,l.organization_id FROM source_listings l JOIN listing_versions v ON v.source_listing_id=l.id AND v.version_number=l.current_version_number WHERE l.opportunity_id=? ORDER BY l.created_at,l.id",
    [opportunityId],
  );
  const selected =
    versions.find((v) => v.listing_id === opportunity.preferred_listing_id) ??
    versions.find((v) => v.listing_id === opportunity.display_listing_id) ??
    versions[0];
  if (!selected) return;
  const record = JSON.parse(
    selected.normalized_payload_json,
  ) as NormalizedRecord;
  const decisions = await Promise.all(
    versions.map((v) =>
      one<{ decision: Relevance; matched_rules_json: string }>(
        db,
        "SELECT decision,matched_rules_json FROM classification_decisions WHERE listing_version_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1",
        [v.id],
      ),
    ),
  );
  const values = decisions.flatMap((d) => (d ? [d.decision] : []));
  const relevance: Relevance =
    values.includes("needs_review") ||
    (values.includes("relevant") && values.includes("not_relevant"))
      ? "needs_review"
      : values.includes("relevant")
        ? "relevant"
        : "not_relevant";
  await db.query(
    "UPDATE opportunities SET title=?,summary=?,organization_id=?,procurement_type=?,country_code=?,region=?,published_at=?,deadline_at=?,budget_min_minor=?,budget_max_minor=?,currency_code=?,publication_status=?,relevance_status=?,display_listing_id=?,updated_at=? WHERE id=?",
    [
      record.title,
      record.description.slice(0, 600),
      selected.organization_id,
      record.procurementType,
      record.countryCode,
      record.region,
      record.publishedAt,
      record.deadlineAt,
      record.budgetMinMinor,
      record.budgetMaxMinor,
      record.currency,
      record.status,
      relevance,
      selected.listing_id,
      now(),
      opportunityId,
    ],
  );
  await db.query("DELETE FROM opportunity_categories WHERE opportunity_id=?", [
    opportunityId,
  ]);
  for (const slug of new Set(
    decisions.flatMap((d) =>
      d ? (JSON.parse(d.matched_rules_json) as string[]) : [],
    ),
  )) {
    await db.query(
      "INSERT OR IGNORE INTO opportunity_categories(opportunity_id,category_id) SELECT ?,id FROM categories WHERE slug=?",
      [opportunityId, slug],
    );
  }
  await db.query("DELETE FROM opportunity_search WHERE opportunity_id=?", [
    opportunityId,
  ]);
  await db.query(
    "INSERT INTO opportunity_search(opportunity_id,title,description) VALUES(?,?,?)",
    [
      opportunityId,
      record.title,
      versions.map((v) => v.description_text).join("\n"),
    ],
  );
}
