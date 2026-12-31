"use server";

import type { ActionState } from "@/types/actions";
import { requireUser } from "@/server/auth/session";
import { getDatabase } from "@/server/database/connection";
import { perform, field } from "@/server/http/actions";
import {
  inviteUser,
  resendInvitation,
  revokeUserSessions,
  updateUser,
} from "@/server/users/service";
import {
  bookmark,
  moveListing,
  preferListing,
  reviewListing,
  saveNote,
  updateWorkflow,
} from "@/server/workflow/service";
import { importSource } from "@/server/ingestion/service";
import { savePolicy, updateSource } from "@/server/ingestion/administration";

export async function inviteAction(_state: ActionState, form: FormData) {
  const user = await requireUser();
  return perform(
    async () =>
      inviteUser(await getDatabase(), user.id, {
        email: field(form, "email"),
        name: field(form, "name"),
        role: field(form, "role"),
      }),
    "Invitation queued. The configured email worker will deliver it.",
  );
}
export async function resendAction(_state: ActionState, form: FormData) {
  const user = await requireUser();
  return perform(
    async () =>
      resendInvitation(await getDatabase(), user.id, field(form, "userId")),
    "New invitation queued; the previous link is revoked.",
  );
}
export async function updateUserAction(_state: ActionState, form: FormData) {
  const user = await requireUser();
  return perform(
    async () =>
      updateUser(await getDatabase(), user.id, {
        userId: field(form, "userId"),
        role: field(form, "role"),
        status: field(form, "status"),
      }),
    "Account updated.",
  );
}
export async function revokeSessionsAction(
  _state: ActionState,
  form: FormData,
) {
  const user = await requireUser();
  return perform(
    async () =>
      revokeUserSessions(await getDatabase(), user.id, field(form, "userId")),
    "Sessions revoked.",
  );
}
export async function bookmarkAction(_state: ActionState, form: FormData) {
  const user = await requireUser();
  return perform(
    async () =>
      bookmark(await getDatabase(), user.id, field(form, "opportunityId")),
    "Bookmark updated.",
  );
}
export async function noteAction(_state: ActionState, form: FormData) {
  const user = await requireUser();
  return perform(
    async () =>
      saveNote(await getDatabase(), user.id, {
        opportunityId: field(form, "opportunityId"),
        noteId: field(form, "noteId") || undefined,
        body: field(form, "body"),
        remove: field(form, "remove") === "1",
      }),
    "Note updated.",
  );
}
export async function workflowAction(_state: ActionState, form: FormData) {
  const user = await requireUser();
  return perform(
    async () =>
      updateWorkflow(await getDatabase(), user.id, {
        opportunityId: field(form, "opportunityId"),
        stage: field(form, "stage"),
        priority: field(form, "priority"),
        assignedTo: field(form, "assignedTo"),
        nextAction: field(form, "nextAction")
          ? new Date(`${field(form, "nextAction")}Z`).toISOString()
          : "",
        reason: field(form, "reason"),
      }),
    "Company workflow updated.",
  );
}
export async function reviewAction(_state: ActionState, form: FormData) {
  const user = await requireUser();
  return perform(
    async () =>
      reviewListing(await getDatabase(), user.id, {
        listingId: field(form, "listingId"),
        decision: field(form, "decision"),
        reason: field(form, "reason"),
      }),
    "Relevance decision saved.",
  );
}
export async function moveListingAction(_state: ActionState, form: FormData) {
  const user = await requireUser();
  return perform(
    async () =>
      moveListing(await getDatabase(), user.id, {
        listingId: field(form, "listingId"),
        targetOpportunityId: field(form, "targetOpportunityId"),
        reason: field(form, "reason"),
      }),
    "Listing reassigned. Original internal notes remain with their opportunity.",
  );
}
export async function preferListingAction(_state: ActionState, form: FormData) {
  const user = await requireUser();
  return perform(
    async () =>
      preferListing(
        await getDatabase(),
        user.id,
        field(form, "opportunityId"),
        field(form, "listingId"),
      ),
    "Display source updated.",
  );
}
export async function importAction(_state: ActionState, form: FormData) {
  const user = await requireUser();
  return perform(async () => {
    await importSource(await getDatabase(), {
      sourceId: field(form, "sourceId"),
      actorId: user.id,
      trigger: "manual",
    });
  }, "Import completed. Review the run history for accepted and rejected records.");
}
export async function sourceAction(_state: ActionState, form: FormData) {
  const user = await requireUser();
  return perform(
    async () =>
      updateSource(await getDatabase(), user.id, {
        id: field(form, "sourceId"),
        enabled: field(form, "enabled") === "1",
        scheduleMinutes: Number(field(form, "scheduleMinutes")),
      }),
    "Source configuration updated.",
  );
}
export async function policyAction(_state: ActionState, form: FormData) {
  const user = await requireUser();
  return perform(
    async () =>
      savePolicy(
        await getDatabase(),
        user.id,
        field(form, "name"),
        field(form, "definition"),
      ),
    "Policy published. Automatic decisions refreshed; manual decisions retained.",
  );
}
