import { z } from "zod";
import type { DataSource } from "typeorm";
import { currencyScale } from "@/config/currency";
import { AppError } from "../errors";
import type { Listing, ListingVersion, Opportunity } from "@/types/domain";
import { authorize } from "../auth/access";
import { one, rows } from "../database/queries";

const filtersSchema = z.object({
  q: z.string().max(200).default(""),
  relevance: z
    .enum(["relevant", "needs_review", "not_relevant", "all"])
    .default("relevant"),
  status: z
    .enum(["", "open", "closed", "cancelled", "awarded", "unknown"])
    .default(""),
  source: z.string().max(100).default(""),
  category: z.string().max(100).default(""),
  organization: z.string().max(100).default(""),
  region: z.string().max(200).default(""),
  stage: z
    .enum([
      "",
      "new",
      "reviewing",
      "shortlisted",
      "preparing_bid",
      "submitted",
      "won",
      "lost",
      "not_pursuing",
    ])
    .default(""),
  assigned: z.string().max(100).default(""),
  bookmarked: z.enum(["", "1"]).default(""),
  deadlineFrom: z
    .string()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/)
    .default(""),
  deadlineTo: z
    .string()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/)
    .default(""),
  currency: z
    .string()
    .regex(/^([A-Z]{3})?$/)
    .default(""),
  budgetMin: z
    .string()
    .regex(/^\d{0,12}(\.\d{1,2})?$/)
    .default(""),
  budgetMax: z
    .string()
    .regex(/^\d{0,12}(\.\d{1,2})?$/)
    .default(""),
  sort: z.enum(["deadline", "newest", "title"]).default("deadline"),
  page: z.coerce.number().int().min(1).max(100000).default(1),
});
export type OpportunityFilters = z.infer<typeof filtersSchema>;
const select = `SELECT o.*,CASE WHEN julianday(o.deadline_at)<julianday('now') THEN 1 ELSE 0 END deadline_passed,g.name organization_name,w.stage,w.priority,w.assigned_to_user_id,w.next_action_at,w.decision_reason,u.full_name assigned_name,
  EXISTS(SELECT 1 FROM opportunity_bookmarks b WHERE b.opportunity_id=o.id AND b.user_id=?) bookmarked,
  (SELECT group_concat(s.name,', ') FROM source_listings l JOIN sources s ON s.id=l.source_id WHERE l.opportunity_id=o.id) source_names,
  (SELECT group_concat(c.name,', ') FROM opportunity_categories oc JOIN categories c ON c.id=oc.category_id WHERE oc.opportunity_id=o.id) category_names
  FROM opportunities o LEFT JOIN organizations g ON g.id=o.organization_id LEFT JOIN opportunity_workflows w ON w.opportunity_id=o.id LEFT JOIN users u ON u.id=w.assigned_to_user_id`;

export async function searchOpportunities(
  db: DataSource,
  actorId: string,
  input: Record<string, unknown>,
) {
  await authorize(db, actorId);
  const filters = filtersSchema.parse(input);
  if ((filters.budgetMin || filters.budgetMax) && !filters.currency)
    throw new AppError("Select a currency when filtering by budget.");
  if (
    filters.budgetMin &&
    filters.budgetMax &&
    Number(filters.budgetMin) > Number(filters.budgetMax)
  )
    throw new AppError("Minimum budget exceeds maximum budget.");
  if (
    filters.deadlineFrom &&
    filters.deadlineTo &&
    filters.deadlineFrom > filters.deadlineTo
  )
    throw new AppError("Invalid deadline range.");
  const where = ["o.archived_at IS NULL"];
  const parameters: unknown[] = [];
  const add = (sql: string, ...values: unknown[]) => {
    where.push(sql);
    parameters.push(...values);
  };
  if (filters.relevance !== "all")
    add("o.relevance_status=?", filters.relevance);
  if (filters.status) add("o.publication_status=?", filters.status);
  if (filters.q.trim()) {
    const terms = filters.q.match(/[\p{L}\p{N}]+/gu)?.slice(0, 15) ?? [];
    if (terms.length)
      add(
        "(o.id IN (SELECT opportunity_id FROM opportunity_search WHERE opportunity_search MATCH ?) OR EXISTS(SELECT 1 FROM source_listings ql WHERE ql.opportunity_id=o.id AND instr(lower(ql.reference_number),lower(?))>0))",
        terms.map((t) => `"${t}"*`).join(" AND "),
        filters.q,
      );
    else add("0=1");
  }
  if (filters.source)
    add(
      "EXISTS(SELECT 1 FROM source_listings l WHERE l.opportunity_id=o.id AND l.source_id=?)",
      filters.source,
    );
  if (filters.category)
    add(
      "EXISTS(SELECT 1 FROM opportunity_categories oc JOIN categories c ON c.id=oc.category_id WHERE oc.opportunity_id=o.id AND c.slug=?)",
      filters.category,
    );
  if (filters.organization) add("o.organization_id=?", filters.organization);
  if (filters.region) add("o.region=?", filters.region);
  if (filters.stage) add("w.stage=?", filters.stage);
  if (filters.assigned)
    add(
      "w.assigned_to_user_id=?",
      filters.assigned === "me" ? actorId : filters.assigned,
    );
  if (filters.bookmarked)
    add(
      "EXISTS(SELECT 1 FROM opportunity_bookmarks b WHERE b.opportunity_id=o.id AND b.user_id=?)",
      actorId,
    );
  if (filters.deadlineFrom)
    add("o.deadline_at>=?", `${filters.deadlineFrom}T00:00:00.000Z`);
  if (filters.deadlineTo)
    add("o.deadline_at<=?", `${filters.deadlineTo}T23:59:59.999Z`);
  if (filters.currency) add("o.currency_code=?", filters.currency);
  if (filters.budgetMin)
    add(
      "o.budget_max_minor>=?",
      Math.round(Number(filters.budgetMin) * currencyScale(filters.currency)),
    );
  if (filters.budgetMax)
    add(
      "o.budget_min_minor<=?",
      Math.round(Number(filters.budgetMax) * currencyScale(filters.currency)),
    );
  const condition = where.join(" AND ");
  const count = (await one<{ count: number }>(
    db,
    `SELECT count(*) count FROM opportunities o LEFT JOIN opportunity_workflows w ON w.opportunity_id=o.id WHERE ${condition}`,
    parameters,
  ))!.count;
  const pageSize = 20;
  const sort = {
    deadline: "o.deadline_at IS NULL,o.deadline_at,o.id",
    newest: "o.first_seen_at DESC,o.id",
    title: "o.title,o.id",
  }[filters.sort];
  const items = await rows<Opportunity>(
    db,
    `${select} WHERE ${condition} ORDER BY ${sort} LIMIT ? OFFSET ?`,
    [actorId, ...parameters, pageSize, (filters.page - 1) * pageSize],
  );
  return {
    filters,
    items,
    total: count,
    pages: Math.max(1, Math.ceil(count / pageSize)),
  };
}

export async function filterOptions(db: DataSource, actorId: string) {
  await authorize(db, actorId);
  return {
    sources: await rows<{ id: string; name: string }>(
      db,
      "SELECT id,name FROM sources ORDER BY name",
    ),
    categories: await rows<{ slug: string; name: string }>(
      db,
      "SELECT slug,name FROM categories WHERE enabled=1 ORDER BY name",
    ),
    organizations: await rows<{ id: string; name: string }>(
      db,
      "SELECT id,name FROM organizations ORDER BY name",
    ),
    regions: await rows<{ region: string }>(
      db,
      "SELECT DISTINCT region FROM opportunities WHERE region IS NOT NULL ORDER BY region",
    ),
    users: await rows<{ id: string; full_name: string }>(
      db,
      "SELECT id,full_name FROM users WHERE status='active' ORDER BY full_name",
    ),
  };
}

export interface Note {
  id: string;
  body: string;
  author_user_id: string;
  author_name: string;
  created_at: string;
  edited_at: string | null;
}
export interface Activity {
  id: string;
  event_type: string;
  actor_name: string | null;
  details_json: string;
  created_at: string;
}
export interface Decision {
  decision: string;
  method: string;
  reason: string;
  created_at: string;
}
export interface Attachment {
  id: string;
  title: string;
  original_url: string;
}

export async function opportunityDetails(
  db: DataSource,
  actorId: string,
  id: string,
) {
  await authorize(db, actorId);
  const opportunity = await one<Opportunity>(db, `${select} WHERE o.id=?`, [
    actorId,
    id,
  ]);
  if (!opportunity) return undefined;
  const listings = await rows<Listing>(
    db,
    "SELECT l.*,s.name source_name FROM source_listings l JOIN sources s ON s.id=l.source_id WHERE l.opportunity_id=? ORDER BY s.name",
    [id],
  );
  const sourceDetails = [];
  for (const listing of listings) {
    const versions = await rows<ListingVersion>(
      db,
      "SELECT * FROM listing_versions WHERE source_listing_id=? ORDER BY version_number DESC",
      [listing.id],
    );
    const current = versions[0]!;
    const attachments = await rows<Attachment>(
      db,
      "SELECT * FROM listing_attachments WHERE listing_version_id=?",
      [current.id],
    );
    const decision = await one<Decision>(
      db,
      "SELECT * FROM classification_decisions WHERE listing_version_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1",
      [current.id],
    );
    sourceDetails.push({ listing, versions, current, attachments, decision });
  }
  const notes = await rows<Note>(
    db,
    "SELECT n.*,u.full_name author_name FROM opportunity_notes n JOIN users u ON u.id=n.author_user_id WHERE n.opportunity_id=? AND n.deleted_at IS NULL ORDER BY n.created_at DESC LIMIT 100",
    [id],
  );
  const activity = await rows<Activity>(
    db,
    "SELECT a.*,u.full_name actor_name FROM opportunity_activity a LEFT JOIN users u ON u.id=a.actor_user_id WHERE a.opportunity_id=? ORDER BY a.created_at DESC,a.rowid DESC LIMIT 100",
    [id],
  );
  return { opportunity, sources: sourceDetails, notes, activity };
}
