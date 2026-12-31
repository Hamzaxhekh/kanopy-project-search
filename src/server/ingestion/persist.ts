import { createHash } from "node:crypto";
import type { ListingVersion } from "@/types/domain";
import { activePolicy, classify, policySchema } from "../classification/policy";
import { activity, now, one, uid, type Database } from "../database/queries";
import { rebuildOpportunity } from "../opportunities/projection";
import type { NormalizedRecord } from "./contracts";

interface ExistingListing {
  id: string;
  opportunity_id: string;
  current_version_number: number;
}

export async function persistRecord(
  db: Database,
  sourceId: string,
  runId: string,
  index: number,
  record: NormalizedRecord,
  raw: unknown,
): Promise<"created" | "updated" | "unchanged"> {
  const time = now();
  const normalizedOrganization = record.organization
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  await db.query(
    "INSERT OR IGNORE INTO organizations(id,name,normalized_name,country_code,region) VALUES(?,?,?,?,?)",
    [
      uid(),
      record.organization,
      normalizedOrganization,
      record.countryCode,
      record.region,
    ],
  );
  const organization = (await one<{ id: string }>(
    db,
    "SELECT id FROM organizations WHERE normalized_name=? AND country_code=?",
    [normalizedOrganization, record.countryCode],
  ))!;
  let listing = await one<ExistingListing>(
    db,
    "SELECT * FROM source_listings WHERE source_id=? AND external_id=?",
    [sourceId, record.externalId],
  );
  const existing = Boolean(listing);
  if (!listing) {
    const matches = record.referenceNumber
      ? ((await db.query(
          "SELECT DISTINCT opportunity_id FROM source_listings WHERE reference_number=? AND organization_id=?",
          [record.referenceNumber, organization.id],
        )) as Array<{ opportunity_id: string }>)
      : [];
    const opportunityId =
      matches.length === 1 ? matches[0]!.opportunity_id : uid();
    if (matches.length !== 1) {
      await db.query(
        "INSERT INTO opportunities(id,title,summary,organization_id,relevance_status,publication_status,first_seen_at,last_seen_at) VALUES(?,?,?,?,'needs_review','unknown',?,?)",
        [
          opportunityId,
          record.title,
          record.description.slice(0, 600),
          organization.id,
          time,
          time,
        ],
      );
      await db.query(
        "INSERT INTO opportunity_workflows(opportunity_id) VALUES(?)",
        [opportunityId],
      );
    }
    listing = {
      id: uid(),
      opportunity_id: opportunityId,
      current_version_number: 0,
    };
    await db.query(
      "INSERT INTO source_listings(id,source_id,opportunity_id,external_id,canonical_url,reference_number,organization_id,current_version_number,availability_status,first_seen_at,last_seen_at,last_seen_run_id) VALUES(?,?,?,?,?,?,?,0,'present',?,?,?)",
      [
        listing.id,
        sourceId,
        opportunityId,
        record.externalId,
        record.sourceUrl,
        record.referenceNumber,
        organization.id,
        time,
        time,
        runId,
      ],
    );
    await activity(
      db,
      opportunityId,
      null,
      matches.length === 1 ? "source.linked" : "opportunity.discovered",
      { sourceId, externalId: record.externalId },
    );
  }
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(record))
    .digest("hex");
  const prior = await one<ListingVersion>(
    db,
    "SELECT * FROM listing_versions WHERE source_listing_id=? AND version_number=?",
    [listing.id, listing.current_version_number],
  );
  let versionId = prior?.id;
  let outcome: "created" | "updated" | "unchanged" = existing
    ? "unchanged"
    : "created";
  if (!prior || prior.content_fingerprint !== fingerprint) {
    versionId = uid();
    outcome = existing ? "updated" : "created";
    const priorRecord = prior
      ? (JSON.parse(prior.normalized_payload_json) as Record<string, unknown>)
      : {};
    const changed = Object.keys(record).filter(
      (key) =>
        JSON.stringify(priorRecord[key]) !==
        JSON.stringify(record[key as keyof NormalizedRecord]),
    );
    const version = listing.current_version_number + 1;
    await db.query(
      "INSERT INTO listing_versions(id,source_listing_id,version_number,ingestion_run_id,content_fingerprint,title,description_text,reference_number,organization_name,procurement_type,eligibility_text,submission_instructions,published_at,deadline_at,published_date_raw,deadline_raw,source_timezone,budget_min_minor,budget_max_minor,currency_code,budget_raw,source_status_raw,source_updated_at,raw_payload_json,normalized_payload_json,changed_fields_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      [
        versionId,
        listing.id,
        version,
        runId,
        fingerprint,
        record.title,
        record.description,
        record.referenceNumber,
        record.organization,
        record.procurementType,
        record.eligibility,
        record.instructions,
        record.publishedAt,
        record.deadlineAt,
        record.publishedRaw,
        record.deadlineRaw,
        record.timezone,
        record.budgetMinMinor,
        record.budgetMaxMinor,
        record.currency,
        record.budgetRaw,
        record.status,
        record.sourceUpdatedAt,
        JSON.stringify(raw),
        JSON.stringify(record),
        JSON.stringify(changed),
      ],
    );
    for (const attachment of record.attachments) {
      await db.query(
        "INSERT INTO listing_attachments(id,listing_version_id,title,original_url) VALUES(?,?,?,?)",
        [uid(), versionId, attachment.title, attachment.url],
      );
    }
    const policy = await activePolicy(db);
    const automatic = classify(
      record.title,
      record.description,
      policySchema.parse(JSON.parse(policy.definition_json)),
    );
    const previousDecision = prior
      ? await one<{
          decision: string;
          method: string;
          reason: string;
          decided_by_user_id: string;
          matched_rules_json: string;
        }>(
          db,
          "SELECT * FROM classification_decisions WHERE listing_version_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1",
          [prior.id],
        )
      : undefined;
    const manual =
      previousDecision?.method === "manual" ? previousDecision : undefined;
    await db.query(
      "INSERT INTO classification_decisions(id,listing_version_id,policy_id,decision,method,matched_rules_json,reason,decided_by_user_id) VALUES(?,?,?,?,?,?,?,?)",
      [
        uid(),
        versionId,
        policy.id,
        manual?.decision ?? automatic.decision,
        manual ? "manual" : "rules",
        manual?.matched_rules_json ?? JSON.stringify(automatic.matches),
        manual
          ? `Retained manual decision after source amendment: ${manual.reason}`
          : automatic.reason,
        manual?.decided_by_user_id ?? null,
      ],
    );
    await db.query(
      "UPDATE source_listings SET current_version_number=? WHERE id=?",
      [version, listing.id],
    );
    if (prior)
      await activity(db, listing.opportunity_id, null, "source.amended", {
        sourceId,
        fields: changed,
        manualDecisionRetained: Boolean(manual),
      });
  }
  await db.query(
    "UPDATE source_listings SET canonical_url=?,reference_number=?,organization_id=?,availability_status='present',last_seen_at=?,last_seen_run_id=?,missing_since_at=NULL,consecutive_missing_runs=0,updated_at=? WHERE id=?",
    [
      record.sourceUrl,
      record.referenceNumber,
      organization.id,
      time,
      runId,
      time,
      listing.id,
    ],
  );
  await db.query(
    "UPDATE opportunities SET last_seen_at=?,updated_at=? WHERE id=?",
    [time, time, listing.opportunity_id],
  );
  await db.query(
    "INSERT INTO ingestion_items(id,run_id,item_index,external_id,source_listing_id,listing_version_id,outcome,raw_payload_json) VALUES(?,?,?,?,?,?,?,?)",
    [
      uid(),
      runId,
      index,
      record.externalId,
      listing.id,
      versionId,
      outcome,
      JSON.stringify(raw),
    ],
  );
  await rebuildOpportunity(db, listing.opportunity_id);
  return outcome;
}
