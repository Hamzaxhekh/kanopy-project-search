import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { unsealData } from "iron-session";
import { createDataSource } from "../src/server/database/data-source";
import { initializePlatform } from "../src/server/database/seed";
import {
  bootstrapSuperAdmin,
  login,
  sessionUser,
  acceptInvitation,
  resetPassword,
  requestPasswordReset,
} from "../src/server/auth/service";
import {
  inviteUser,
  resendInvitation,
  updateUser,
} from "../src/server/users/service";
import { importSource } from "../src/server/ingestion/service";
import { readSource } from "../src/server/ingestion/adapters";
import { one, rows } from "../src/server/database/queries";
import {
  bookmark,
  reviewListing,
  updateWorkflow,
  moveListing,
  saveNote,
} from "../src/server/workflow/service";
import { searchOpportunities } from "../src/server/opportunities/queries";
import type { Source, User } from "../src/types/domain";

const db = createDataSource(":memory:");
const password = "Test-only-password-2027!";
let admin: User;
let ordinary: User;
process.env.APP_URL = "http://localhost:3002";
process.env.DELIVERY_SECRET =
  "test-only-delivery-secret-with-at-least-32-characters";

before(async () => {
  await db.initialize();
  await db.runMigrations();
  await initializePlatform(db);
  await bootstrapSuperAdmin(db, {
    email: "owner@example.invalid",
    name: "Test owner",
    password,
  });
  admin = (await one<User>(
    db,
    "SELECT * FROM users WHERE role='super_admin'",
  ))!;
});
after(async () => {
  await db.destroy();
});

async function emailToken(userId: string): Promise<string> {
  const item = (await one<{ payload_json: string }>(
    db,
    "SELECT payload_json FROM email_outbox WHERE recipient_user_id=? AND status='pending' ORDER BY created_at DESC,rowid DESC LIMIT 1",
    [userId],
  ))!;
  const { sealed } = JSON.parse(item.payload_json) as { sealed: string };
  return (
    await unsealData<{ token: string }>(sealed, {
      password: process.env.DELIVERY_SECRET!,
    })
  ).token;
}

test("migrations create the platform and seed is idempotent", async () => {
  await initializePlatform(db);
  assert.equal((await rows(db, "SELECT * FROM sources")).length, 3);
  assert.equal(await db.showMigrations(), false);
  assert.deepEqual(await db.query("PRAGMA foreign_key_check"), []);
});

test("Super Admin invites; invitation is single-use and resending revokes the prior token", async () => {
  await inviteUser(db, admin.id, {
    email: "member@example.invalid",
    name: "Test member",
    role: "user",
  });
  ordinary = (await one<User>(
    db,
    "SELECT * FROM users WHERE normalized_email='member@example.invalid'",
  ))!;
  const firstToken = await emailToken(ordinary.id);
  await resendInvitation(db, admin.id, ordinary.id);
  const token = await emailToken(ordinary.id);
  await assert.rejects(
    acceptInvitation(db, { token: firstToken, name: "Member", password }),
  );
  await acceptInvitation(db, { token, name: "Member", password });
  await assert.rejects(
    acceptInvitation(db, { token, name: "Member", password }),
  );
  await assert.rejects(
    inviteUser(db, ordinary.id, {
      email: "other@example.invalid",
      name: "Other",
      role: "super_admin",
    }),
  );
});

test("sessions are revocable and last active Super Admin is protected", async () => {
  const session = await login(db, {
    email: "member@example.invalid",
    password,
  });
  assert.equal((await sessionUser(db, session.token))?.id, ordinary.id);
  await updateUser(db, admin.id, {
    userId: ordinary.id,
    role: "user",
    status: "deactivated",
  });
  assert.equal(await sessionUser(db, session.token), undefined);
  await assert.rejects(
    login(db, { email: "member@example.invalid", password }),
  );
  await assert.rejects(
    updateUser(db, admin.id, {
      userId: admin.id,
      role: "user",
      status: "active",
    }),
  );
  await updateUser(db, admin.id, {
    userId: ordinary.id,
    role: "user",
    status: "active",
  });
});

test("password reset is single-use and invalidates prior sessions", async () => {
  const session = await login(db, { email: ordinary.email, password });
  await requestPasswordReset(db, ordinary.email);
  const token = await emailToken(ordinary.id);
  await resetPassword(db, { token, password });
  assert.equal(await sessionUser(db, session.token), undefined);
  await assert.rejects(resetPassword(db, { token, password }));
});

test("imports preserve source listings, quarantine malformed data, and do not duplicate on repeat", async () => {
  for (const source of await rows<Source>(
    db,
    "SELECT * FROM sources ORDER BY key",
  )) {
    const first = await importSource(db, {
      sourceId: source.id,
      trigger: "cli",
    });
    const second = await importSource(db, {
      sourceId: source.id,
      trigger: "cli",
    });
    assert.equal(second.created, 0);
    assert.equal(second.updated, 0);
    assert.equal(second.unchanged, first.created);
  }
  assert.equal(
    (await one<{ count: number }>(
      db,
      "SELECT count(*) count FROM source_listings",
    ))!.count,
    12,
  );
  assert.equal(
    (await one<{ count: number }>(
      db,
      "SELECT count(*) count FROM opportunities",
    ))!.count,
    11,
  );
  assert.equal(
    (await one<{ count: number }>(
      db,
      "SELECT count(*) count FROM listing_versions",
    ))!.count,
    12,
  );
  assert.equal(
    (await one<{ count: number }>(
      db,
      "SELECT count(*) count FROM ingestion_items WHERE outcome='rejected'",
    ))!.count,
    2,
  );
});

test("source amendments add versions; partial snapshots never mark listings missing; manual decisions persist", async () => {
  const source = (await one<Source>(
    db,
    "SELECT * FROM sources WHERE key='digital-department'",
  ))!;
  const listing = (await one<{ id: string; opportunity_id: string }>(
    db,
    "SELECT * FROM source_listings WHERE source_id=? AND external_id='DS-02'",
    [source.id],
  ))!;
  await reviewListing(db, admin.id, {
    listingId: listing.id,
    decision: "not_relevant",
    reason: "Outside our current service scope.",
  });
  const batch = structuredClone(readSource(source.key));
  const record = batch.records[1]!.normalized as Record<string, unknown>;
  record.deadlineAt = "2027-03-01T12:00:00Z";
  record.deadlineRaw = record.deadlineAt;
  batch.complete = false;
  const result = await importSource(
    db,
    { sourceId: source.id, trigger: "cli" },
    batch,
  );
  assert.equal(result.updated, 1);
  assert.equal(
    (await one<{ current_version_number: number }>(
      db,
      "SELECT * FROM source_listings WHERE id=?",
      [listing.id],
    ))!.current_version_number,
    2,
  );
  assert.equal(
    (await one<{ relevance_status: string }>(
      db,
      "SELECT * FROM opportunities WHERE id=?",
      [listing.opportunity_id],
    ))!.relevance_status,
    "not_relevant",
  );
  assert.equal(
    (
      await rows(
        db,
        "SELECT * FROM source_listings WHERE availability_status='missing'",
      )
    ).length,
    0,
  );
});

test("search, bookmarks, workflow permissions, notes and reversible listing reassignment work", async () => {
  const results = await searchOpportunities(db, ordinary.id, {
    q: "citizen",
    relevance: "all",
  });
  assert.equal(results.total, 1);
  const opportunity = results.items[0]!;
  await bookmark(db, ordinary.id, opportunity.id);
  assert.equal(
    (
      await searchOpportunities(db, ordinary.id, {
        bookmarked: "1",
        relevance: "all",
      })
    ).total,
    1,
  );
  await saveNote(db, ordinary.id, {
    opportunityId: opportunity.id,
    body: "Review the amended source deadline.",
  });
  await assert.rejects(
    updateWorkflow(db, ordinary.id, {
      opportunityId: opportunity.id,
      stage: "reviewing",
      assignedTo: ordinary.id,
      nextAction: "",
      priority: "high",
      reason: "",
    }),
  );
  await updateWorkflow(db, admin.id, {
    opportunityId: opportunity.id,
    stage: "reviewing",
    assignedTo: ordinary.id,
    nextAction: "",
    priority: "high",
    reason: "",
  });
  const listing = (await one<{ id: string }>(
    db,
    "SELECT id FROM source_listings WHERE opportunity_id=? LIMIT 1",
    [opportunity.id],
  ))!;
  await moveListing(db, admin.id, {
    listingId: listing.id,
    targetOpportunityId: "",
    reason: "Test separating a source listing.",
  });
  const moved = (await one<{ opportunity_id: string }>(
    db,
    "SELECT opportunity_id FROM source_listings WHERE id=?",
    [listing.id],
  ))!;
  assert.notEqual(moved.opportunity_id, opportunity.id);
  await moveListing(db, admin.id, {
    listingId: listing.id,
    targetOpportunityId: opportunity.id,
    reason: "Restore the reviewed relationship.",
  });
  assert.deepEqual(await db.query("PRAGMA foreign_key_check"), []);
});
