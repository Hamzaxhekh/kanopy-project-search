import { EntitySchema, type EntitySchemaColumnOptions } from "typeorm";
import type { User } from "@/types/domain";

const text = (nullable = false): EntitySchemaColumnOptions => ({
  type: String,
  nullable,
});
const id: EntitySchemaColumnOptions = { type: String, primary: true };
const timestamps = { created_at: text(), updated_at: text() };

export const UserEntity = new EntitySchema<User>({
  name: "User",
  tableName: "users",
  columns: {
    id,
    email: text(),
    normalized_email: { ...text(), unique: true },
    full_name: text(),
    password_hash: text(true),
    role: text(),
    status: text(),
    invited_by_user_id: text(true),
    activated_at: text(true),
    last_login_at: text(true),
    ...timestamps,
  },
});

export const SourceEntity = new EntitySchema({
  name: "Source",
  tableName: "sources",
  columns: {
    id,
    key: { ...text(), unique: true },
    name: text(),
    official_base_url: text(true),
    country_code: text(true),
    region: text(true),
    adapter_type: text(),
    adapter_config_json: text(),
    schedule_minutes: { type: Number },
    enabled: { type: Number },
    last_success_at: text(true),
    last_attempt_at: text(true),
    created_by_user_id: text(true),
    ...timestamps,
  },
});

export const OpportunityEntity = new EntitySchema({
  name: "Opportunity",
  tableName: "opportunities",
  columns: {
    id,
    title: text(),
    summary: text(),
    organization_id: text(true),
    procurement_type: text(true),
    country_code: text(true),
    region: text(true),
    published_at: text(true),
    deadline_at: text(true),
    budget_min_minor: { type: Number, nullable: true },
    budget_max_minor: { type: Number, nullable: true },
    currency_code: text(true),
    relevance_status: text(),
    publication_status: text(),
    preferred_listing_id: text(true),
    display_listing_id: text(true),
    first_seen_at: text(),
    last_seen_at: text(),
    archived_at: text(true),
    ...timestamps,
  },
});
