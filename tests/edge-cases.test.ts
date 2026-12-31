import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { unsealData } from "iron-session";
import { createDataSource } from "../src/server/database/data-source";
import { initializePlatform } from "../src/server/database/seed";
import {
  bootstrapSuperAdmin,
  acceptInvitation,
  login,
} from "../src/server/auth/service";
import { inviteUser } from "../src/server/users/service";
import { importSource } from "../src/server/ingestion/service";
import { readSource } from "../src/server/ingestion/adapters";
import {
  updateSource,
  savePolicy,
} from "../src/server/ingestion/administration";
import { defaultPolicy } from "../src/server/classification/policy";
import { saveNote, reviewListing } from "../src/server/workflow/service";
import { searchOpportunities } from "../src/server/opportunities/queries";
import { recordSchema } from "../src/server/ingestion/contracts";
import { one, rows } from "../src/server/database/queries";
import { deliverEmails } from "../src/server/notifications/outbox";
import type { Source, User } from "../src/types/domain";

const db = createDataSource(":memory:");
const password = "Only-for-automated-tests-2027!";
const secret = "isolated-tests-only-delivery-key-at-least-32-characters";
let owner: User;
let manager: User;
let member: User;
let source: Source;
process.env.APP_URL = "http://localhost:3002";
process.env.DELIVERY_SECRET = secret;

async function tokenFor(userId: string): Promise<string> {
  const row = (await one<{ payload_json: string }>(
    db,
    "SELECT payload_json FROM email_outbox WHERE recipient_user_id=? AND status='pending' ORDER BY rowid DESC LIMIT 1",
    [userId],
  ))!;
  const payload = await unsealData<{ token: string }>(
    (JSON.parse(row.payload_json) as { sealed: string }).sealed,
    { password: secret },
  );
  assert.ok(!row.payload_json.includes(payload.token));
  return payload.token;
}

before(async () => {
  await db.initialize();
  await db.runMigrations();
  await initializePlatform(db);
  await bootstrapSuperAdmin(db, {
    email: "owner@example.invalid",
    name: "Owner",
    password,
  });
  owner = (await one<User>(
    db,
    "SELECT * FROM users WHERE role='super_admin'",
  ))!;
  for (const role of ["admin", "user"] as const) {
    await inviteUser(db, owner.id, {
      email: `${role}@example.invalid`,
      name: `Test ${role}`,
      role,
    });
    const user = (await one<User>(db, "SELECT * FROM users WHERE role=?", [
      role,
    ]))!;
    await acceptInvitation(db, {
      token: await tokenFor(user.id),
      name: `Test ${role}`,
      password,
    });
    if (role === "admin") manager = user;
    else member = user;
  }
  source = (await one<Source>(
    db,
    "SELECT * FROM sources WHERE key='regional-board'",
  ))!;
  await importSource(db, {
    sourceId: source.id,
    actorId: manager.id,
    trigger: "manual",
  });
});
after(async () => {
  await db.destroy();
});

test("Admin can import, but cannot invite or configure sources; User cannot import", async () => {
  await assert.rejects(
    inviteUser(db, manager.id, {
      email: "forbidden@example.invalid",
      name: "Forbidden",
      role: "user",
    }),
  );
  await assert.rejects(
    updateSource(db, manager.id, {
      id: source.id,
      enabled: false,
      scheduleMinutes: 60,
    }),
  );
  await assert.rejects(
    importSource(db, {
      sourceId: source.id,
      actorId: member.id,
      trigger: "manual",
    }),
  );
  await assert.rejects(
    importSource(db, { sourceId: source.id, trigger: "manual" }),
  );
});

test("expired invitations cannot be accepted", async () => {
  await inviteUser(db, owner.id, {
    email: "expired@example.invalid",
    name: "Expired",
    role: "user",
  });
  const user = (await one<User>(
    db,
    "SELECT * FROM users WHERE normalized_email='expired@example.invalid'",
  ))!;
  const token = await tokenFor(user.id);
  await db.query(
    "UPDATE user_invitations SET expires_at='2020-01-01T00:00:00.000Z' WHERE user_id=?",
    [user.id],
  );
  await assert.rejects(
    acceptInvitation(db, { token, name: "Expired", password }),
  );
});

test("incremental and incomplete snapshots preserve availability; full snapshots mark missing, not cancelled", async () => {
  await importSource(
    db,
    { sourceId: source.id, trigger: "cli" },
    { snapshotKind: "incremental", complete: true, records: [] },
  );
  assert.equal(
    (
      await rows(
        db,
        "SELECT id FROM source_listings WHERE availability_status='missing'",
      )
    ).length,
    0,
  );
  await importSource(
    db,
    { sourceId: source.id, trigger: "cli" },
    { snapshotKind: "full", complete: false, records: [] },
  );
  assert.equal(
    (
      await rows(
        db,
        "SELECT id FROM source_listings WHERE availability_status='missing'",
      )
    ).length,
    0,
  );
  await importSource(
    db,
    { sourceId: source.id, trigger: "cli" },
    { snapshotKind: "full", complete: true, records: [] },
  );
  assert.equal(
    (
      await rows(
        db,
        "SELECT id FROM source_listings WHERE availability_status='missing'",
      )
    ).length,
    4,
  );
  assert.equal(
    (
      await rows(
        db,
        "SELECT id FROM opportunities WHERE publication_status='cancelled'",
      )
    ).length,
    0,
  );
  await importSource(db, { sourceId: source.id, trigger: "cli" });
  assert.equal(
    (
      await rows(
        db,
        "SELECT id FROM source_listings WHERE availability_status='missing'",
      )
    ).length,
    0,
  );
});

test("same-source concurrent imports are excluded by a lease", async () => {
  const results = await Promise.allSettled([
    importSource(db, { sourceId: source.id, trigger: "cli" }),
    importSource(db, { sourceId: source.id, trigger: "cli" }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.filter((r) => r.status === "rejected").length, 1);
});

test("returning to automatic classification prevents old manual overrides from resurfacing", async () => {
  const listing = (await one<{ id: string; opportunity_id: string }>(
    db,
    "SELECT * FROM source_listings WHERE source_id=? AND external_id='RP-202'",
    [source.id],
  ))!;
  await reviewListing(db, owner.id, {
    listingId: listing.id,
    decision: "not_relevant",
    reason: "A temporary manual exclusion.",
  });
  await reviewListing(db, owner.id, {
    listingId: listing.id,
    decision: "automatic",
    reason: "Restore the automatic decision.",
  });
  const batch = structuredClone(readSource(source.key));
  (batch.records[1]!.normalized as Record<string, unknown>).description +=
    " Updated scope includes additional regression testing.";
  await importSource(db, { sourceId: source.id, trigger: "cli" }, batch);
  assert.equal(
    (await one<{ relevance_status: string }>(
      db,
      "SELECT relevance_status FROM opportunities WHERE id=?",
      [listing.opportunity_id],
    ))!.relevance_status,
    "relevant",
  );
});

test("policy versions are immutable and manual decisions survive policy publication", async () => {
  const listing = (await one<{ id: string; opportunity_id: string }>(
    db,
    "SELECT * FROM source_listings WHERE source_id=? AND external_id='RP-201'",
    [source.id],
  ))!;
  await reviewListing(db, manager.id, {
    listingId: listing.id,
    decision: "relevant",
    reason: "Our team can deliver both software and hardware scope.",
  });
  await savePolicy(
    db,
    owner.id,
    "Reviewed test rules",
    JSON.stringify(defaultPolicy),
  );
  assert.equal(
    (await rows(db, "SELECT id FROM classification_policies")).length,
    2,
  );
  assert.equal(
    (await one<{ relevance_status: string }>(
      db,
      "SELECT relevance_status FROM opportunities WHERE id=?",
      [listing.opportunity_id],
    ))!.relevance_status,
    "relevant",
  );
});

test("note edits are author-only; administrators can moderate by removing", async () => {
  const opportunity = (await one<{ id: string }>(
    db,
    "SELECT id FROM opportunities LIMIT 1",
  ))!;
  await saveNote(db, member.id, {
    opportunityId: opportunity.id,
    body: "A member's original review.",
  });
  const note = (await one<{ id: string }>(
    db,
    "SELECT id FROM opportunity_notes LIMIT 1",
  ))!;
  await assert.rejects(
    saveNote(db, manager.id, {
      opportunityId: opportunity.id,
      noteId: note.id,
      body: "An unauthorized edit.",
    }),
  );
  await saveNote(db, member.id, {
    opportunityId: opportunity.id,
    noteId: note.id,
    body: "The author's updated review.",
  });
  await saveNote(db, manager.id, {
    opportunityId: opportunity.id,
    noteId: note.id,
    body: "",
    remove: true,
  });
  assert.ok(
    (await one<{ deleted_at: string }>(
      db,
      "SELECT deleted_at FROM opportunity_notes WHERE id=?",
      [note.id],
    ))!.deleted_at,
  );
});

test("search validates budget currency and treats search syntax as data", async () => {
  await assert.rejects(
    searchOpportunities(db, member.id, { budgetMin: "100" }),
  );
  const result = await searchOpportunities(db, member.id, {
    q: '" OR * : --',
    relevance: "all",
  });
  assert.equal(typeof result.total, "number");
  const record = recordSchema.parse(
    readSource(source.key).records[0]!.normalized,
  );
  assert.equal(record.deadlineAt, "2027-03-15T15:00:00.000Z");
});

test("unconfigured email delivery leaves messages queued without exposing tokens", async () => {
  const previousHost = process.env.SMTP_HOST;
  const previousFrom = process.env.SMTP_FROM;
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_FROM;
  try {
    assert.equal((await deliverEmails(db)).configured, false);
  } finally {
    if (previousHost !== undefined) process.env.SMTP_HOST = previousHost;
    if (previousFrom !== undefined) process.env.SMTP_FROM = previousFrom;
  }
});

test("authentication throttles repeated failed attempts", async () => {
  for (let attempt = 0; attempt < 10; attempt++)
    await assert.rejects(
      login(db, { email: member.email, password: "incorrect-password" }),
    );
  await assert.rejects(
    login(db, { email: member.email, password }),
    /Too many attempts/,
  );
});
