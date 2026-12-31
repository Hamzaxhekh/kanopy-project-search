import type { DataSource } from "typeorm";
import { z } from "zod";
import { authorize } from "../auth/access";
import { audit, now, one, rows, uid, write } from "../database/queries";
import { AppError } from "../errors";
import { activePolicy, classify, policySchema } from "../classification/policy";
import { rebuildOpportunity } from "../opportunities/projection";

export async function updateSource(
  db: DataSource,
  actorId: string,
  input: { id: string; enabled: boolean; scheduleMinutes: number },
): Promise<void> {
  const minutes = z
    .number()
    .int()
    .min(5)
    .max(10080)
    .parse(input.scheduleMinutes);
  await write(db, async (manager) => {
    await authorize(manager, actorId, ["super_admin"]);
    if (!(await one(manager, "SELECT id FROM sources WHERE id=?", [input.id])))
      throw new AppError("Source not found.");
    await manager.query(
      "UPDATE sources SET enabled=?,schedule_minutes=?,updated_at=? WHERE id=?",
      [Number(input.enabled), minutes, now(), input.id],
    );
    await audit(manager, actorId, "source.configured", "source", input.id, {
      enabled: input.enabled,
      scheduleMinutes: minutes,
    });
  });
}

export async function savePolicy(
  db: DataSource,
  actorId: string,
  name: string,
  definition: string,
): Promise<void> {
  const title = z.string().trim().min(2).max(100).parse(name);
  let raw: unknown;
  try {
    raw = JSON.parse(definition);
  } catch {
    throw new AppError("Classification rules must be valid JSON.");
  }
  const policy = policySchema.parse(raw);
  if (
    new Set(policy.categories.map((c) => c.slug)).size !==
    policy.categories.length
  )
    throw new AppError("Category slugs must be unique.");
  await write(db, async (manager) => {
    await authorize(manager, actorId, ["super_admin"]);
    const previous = await activePolicy(manager);
    const id = uid();
    await manager.query(
      "INSERT INTO classification_policies(id,version,name,definition_json,created_by_user_id) VALUES(?,?,?,?,?)",
      [id, previous.version + 1, title, JSON.stringify(policy), actorId],
    );
    for (const category of policy.categories) {
      await manager.query(
        "INSERT INTO categories(id,slug,name) VALUES(?,?,?) ON CONFLICT(slug) DO UPDATE SET name=excluded.name,updated_at=?",
        [uid(), category.slug, category.name, now()],
      );
    }
    const versions = await rows<{
      id: string;
      title: string;
      description_text: string;
      opportunity_id: string;
      method: string;
    }>(
      manager,
      "SELECT v.id,v.title,v.description_text,l.opportunity_id,(SELECT d.method FROM classification_decisions d WHERE d.listing_version_id=v.id ORDER BY d.created_at DESC,d.rowid DESC LIMIT 1) method FROM source_listings l JOIN listing_versions v ON v.source_listing_id=l.id AND v.version_number=l.current_version_number",
    );
    const changed = new Set<string>();
    for (const version of versions) {
      if (version.method === "manual") continue;
      const decision = classify(
        version.title,
        version.description_text,
        policy,
      );
      await manager.query(
        "INSERT INTO classification_decisions(id,listing_version_id,policy_id,decision,method,matched_rules_json,reason,decided_by_user_id) VALUES(?,?,?,?,'rules',?,?,?)",
        [
          uid(),
          version.id,
          id,
          decision.decision,
          JSON.stringify(decision.matches),
          decision.reason,
          actorId,
        ],
      );
      changed.add(version.opportunity_id);
    }
    for (const opportunityId of changed)
      await rebuildOpportunity(manager, opportunityId);
    await audit(
      manager,
      actorId,
      "classification.policy_published",
      "policy",
      id,
      { version: previous.version + 1, opportunitiesUpdated: changed.size },
    );
  });
}
