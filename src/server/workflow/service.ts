import type { DataSource } from "typeorm";
import { z } from "zod";
import { relevanceValues, stages } from "@/types/domain";
import { canManage } from "@/config/permissions";
import { authorize } from "../auth/access";
import { activePolicy, classify, policySchema } from "../classification/policy";
import {
  activity,
  audit,
  now,
  one,
  rows,
  uid,
  write,
} from "../database/queries";
import { AppError } from "../errors";
import { rebuildOpportunity } from "../opportunities/projection";

export async function bookmark(
  db: DataSource,
  actorId: string,
  opportunityId: string,
): Promise<void> {
  await write(db, async (manager) => {
    await authorize(manager, actorId);
    if (
      !(await one(manager, "SELECT id FROM opportunities WHERE id=?", [
        opportunityId,
      ]))
    )
      throw new AppError("Opportunity not found.");
    const existing = await one(
      manager,
      "SELECT user_id FROM opportunity_bookmarks WHERE user_id=? AND opportunity_id=?",
      [actorId, opportunityId],
    );
    if (existing)
      await manager.query(
        "DELETE FROM opportunity_bookmarks WHERE user_id=? AND opportunity_id=?",
        [actorId, opportunityId],
      );
    else
      await manager.query(
        "INSERT INTO opportunity_bookmarks(user_id,opportunity_id) VALUES(?,?)",
        [actorId, opportunityId],
      );
  });
}

export async function saveNote(
  db: DataSource,
  actorId: string,
  input: {
    opportunityId: string;
    noteId?: string;
    body: string;
    remove?: boolean;
  },
): Promise<void> {
  const body = input.remove
    ? ""
    : z.string().trim().min(1).max(10000).parse(input.body);
  await write(db, async (manager) => {
    const actor = await authorize(manager, actorId);
    if (
      !(await one(manager, "SELECT id FROM opportunities WHERE id=?", [
        input.opportunityId,
      ]))
    )
      throw new AppError("Opportunity not found.");
    if (input.noteId) {
      const note = await one<{ author_user_id: string }>(
        manager,
        "SELECT author_user_id FROM opportunity_notes WHERE id=? AND opportunity_id=? AND deleted_at IS NULL",
        [input.noteId, input.opportunityId],
      );
      if (
        !note ||
        (note.author_user_id !== actorId &&
          !(input.remove && canManage(actor.role)))
      )
        throw new AppError(
          "Only the author can edit this note. Administrators can remove notes.",
          "FORBIDDEN",
        );
      if (input.remove)
        await manager.query(
          "UPDATE opportunity_notes SET deleted_at=?,updated_at=? WHERE id=?",
          [now(), now(), input.noteId],
        );
      else
        await manager.query(
          "UPDATE opportunity_notes SET body=?,edited_at=?,updated_at=? WHERE id=?",
          [body, now(), now(), input.noteId],
        );
    } else {
      if (input.remove) throw new AppError("Choose a note to remove.");
      await manager.query(
        "INSERT INTO opportunity_notes(id,opportunity_id,author_user_id,body) VALUES(?,?,?,?)",
        [uid(), input.opportunityId, actorId, body],
      );
    }
    await activity(
      manager,
      input.opportunityId,
      actorId,
      input.remove
        ? "note.removed"
        : input.noteId
          ? "note.edited"
          : "note.added",
    );
    await audit(
      manager,
      actorId,
      input.remove ? "note.removed" : "note.saved",
      "opportunity",
      input.opportunityId,
    );
  });
}

export async function updateWorkflow(
  db: DataSource,
  actorId: string,
  input: {
    opportunityId: string;
    stage: string;
    priority: string;
    assignedTo: string;
    nextAction: string;
    reason: string;
  },
): Promise<void> {
  const stage = z.enum(stages).parse(input.stage);
  const priority = z.enum(["low", "normal", "high"]).parse(input.priority);
  const reason = z.string().trim().max(2000).parse(input.reason);
  const nextAction = input.nextAction
    ? z.string().datetime({ offset: true }).parse(input.nextAction)
    : null;
  if (stage === "not_pursuing" && !reason)
    throw new AppError("Provide a reason for not pursuing this opportunity.");
  await write(db, async (manager) => {
    await authorize(manager, actorId, ["super_admin", "admin"]);
    if (
      !(await one(manager, "SELECT id FROM opportunities WHERE id=?", [
        input.opportunityId,
      ]))
    )
      throw new AppError("Opportunity not found.");
    if (
      input.assignedTo &&
      !(await one(
        manager,
        "SELECT id FROM users WHERE id=? AND status='active'",
        [input.assignedTo],
      ))
    )
      throw new AppError("Assign an active company user.");
    await manager.query(
      "UPDATE opportunity_workflows SET stage=?,priority=?,assigned_to_user_id=?,next_action_at=?,decision_reason=?,updated_by_user_id=?,updated_at=? WHERE opportunity_id=?",
      [
        stage,
        priority,
        input.assignedTo || null,
        nextAction,
        reason || null,
        actorId,
        now(),
        input.opportunityId,
      ],
    );
    await activity(manager, input.opportunityId, actorId, "workflow.updated", {
      stage,
      priority,
      assignedTo: input.assignedTo || null,
    });
    await audit(
      manager,
      actorId,
      "workflow.updated",
      "opportunity",
      input.opportunityId,
      { stage, priority },
    );
  });
}

export async function reviewListing(
  db: DataSource,
  actorId: string,
  input: { listingId: string; decision: string; reason: string },
): Promise<void> {
  const decision = z
    .enum([...relevanceValues, "automatic"])
    .parse(input.decision);
  const reason = z.string().trim().min(5).max(2000).parse(input.reason);
  await write(db, async (manager) => {
    await authorize(manager, actorId, ["super_admin", "admin"]);
    const version = await one<{
      id: string;
      opportunity_id: string;
      title: string;
      description_text: string;
    }>(
      manager,
      "SELECT v.*,l.opportunity_id FROM source_listings l JOIN listing_versions v ON v.source_listing_id=l.id AND v.version_number=l.current_version_number WHERE l.id=?",
      [input.listingId],
    );
    if (!version) throw new AppError("Listing not found.");
    const policy = await activePolicy(manager);
    const automatic = classify(
      version.title,
      version.description_text,
      policySchema.parse(JSON.parse(policy.definition_json)),
    );
    await manager.query(
      "INSERT INTO classification_decisions(id,listing_version_id,policy_id,decision,method,matched_rules_json,reason,decided_by_user_id) VALUES(?,?,?,?,?,?,?,?)",
      [
        uid(),
        version.id,
        policy.id,
        decision === "automatic" ? automatic.decision : decision,
        decision === "automatic" ? "rules" : "manual",
        JSON.stringify(automatic.matches),
        decision === "automatic"
          ? `${reason} Automatic rules: ${automatic.reason}`
          : reason,
        actorId,
      ],
    );
    await rebuildOpportunity(manager, version.opportunity_id);
    await activity(
      manager,
      version.opportunity_id,
      actorId,
      "classification.reviewed",
      { listingId: input.listingId, decision, reason },
    );
    await audit(
      manager,
      actorId,
      "classification.reviewed",
      "listing",
      input.listingId,
      { decision },
    );
  });
}

export async function moveListing(
  db: DataSource,
  actorId: string,
  input: { listingId: string; targetOpportunityId: string; reason: string },
): Promise<void> {
  const reason = z.string().trim().min(5).max(2000).parse(input.reason);
  await write(db, async (manager) => {
    await authorize(manager, actorId, ["super_admin", "admin"]);
    const listing = await one<{
      opportunity_id: string;
      first_seen_at: string;
      last_seen_at: string;
    }>(manager, "SELECT * FROM source_listings WHERE id=?", [input.listingId]);
    if (!listing) throw new AppError("Listing not found.");
    const oldId = listing.opportunity_id;
    const targetId = input.targetOpportunityId || uid();
    if (targetId === oldId)
      throw new AppError("The listing already belongs to this opportunity.");
    if (input.targetOpportunityId) {
      if (
        !(await one(
          manager,
          "SELECT id FROM opportunities WHERE id=? AND archived_at IS NULL",
          [targetId],
        ))
      )
        throw new AppError("Target opportunity not found.");
    } else {
      await manager.query(
        "INSERT INTO opportunities(id,title,summary,relevance_status,publication_status,first_seen_at,last_seen_at) VALUES(?,'Separated listing','','needs_review','unknown',?,?)",
        [targetId, listing.first_seen_at, listing.last_seen_at],
      );
      await manager.query(
        "INSERT INTO opportunity_workflows(opportunity_id) VALUES(?)",
        [targetId],
      );
    }
    await manager.query(
      "UPDATE source_listings SET opportunity_id=?,updated_at=? WHERE id=?",
      [targetId, now(), input.listingId],
    );
    await manager.query(
      "UPDATE opportunities SET preferred_listing_id=NULL,display_listing_id=NULL WHERE id=? AND (preferred_listing_id=? OR display_listing_id=?)",
      [oldId, input.listingId, input.listingId],
    );
    const remaining = await rows(
      manager,
      "SELECT id FROM source_listings WHERE opportunity_id=?",
      [oldId],
    );
    if (!remaining.length) {
      await manager.query(
        "UPDATE opportunities SET archived_at=?,updated_at=? WHERE id=?",
        [now(), now(), oldId],
      );
      await manager.query(
        "DELETE FROM opportunity_search WHERE opportunity_id=?",
        [oldId],
      );
    } else await rebuildOpportunity(manager, oldId);
    await rebuildOpportunity(manager, targetId);
    await activity(manager, oldId, actorId, "source.moved_out", {
      targetOpportunityId: targetId,
      listingId: input.listingId,
      reason,
    });
    await activity(manager, targetId, actorId, "source.moved_in", {
      previousOpportunityId: oldId,
      listingId: input.listingId,
      reason,
    });
    await audit(
      manager,
      actorId,
      "listing.reassigned",
      "listing",
      input.listingId,
      { oldId, targetId, reason },
    );
  });
}

export async function preferListing(
  db: DataSource,
  actorId: string,
  opportunityId: string,
  listingId: string,
): Promise<void> {
  await write(db, async (manager) => {
    await authorize(manager, actorId, ["super_admin", "admin"]);
    if (
      !(await one(
        manager,
        "SELECT id FROM source_listings WHERE id=? AND opportunity_id=?",
        [listingId, opportunityId],
      ))
    )
      throw new AppError("Listing does not belong to this opportunity.");
    await manager.query(
      "UPDATE opportunities SET preferred_listing_id=? WHERE id=?",
      [listingId, opportunityId],
    );
    await rebuildOpportunity(manager, opportunityId);
    await activity(
      manager,
      opportunityId,
      actorId,
      "source.preference_updated",
      { listingId },
    );
    await audit(
      manager,
      actorId,
      "source.preference_updated",
      "opportunity",
      opportunityId,
      { listingId },
    );
  });
}
