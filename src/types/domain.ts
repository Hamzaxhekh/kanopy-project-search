export const roles = ["super_admin", "admin", "user"] as const;
export type Role = (typeof roles)[number];
export const stages = [
  "new",
  "reviewing",
  "shortlisted",
  "preparing_bid",
  "submitted",
  "won",
  "lost",
  "not_pursuing",
] as const;
export type Stage = (typeof stages)[number];
export const relevanceValues = [
  "relevant",
  "needs_review",
  "not_relevant",
] as const;
export type Relevance = (typeof relevanceValues)[number];
export type UserStatus = "invited" | "active" | "deactivated";

export interface User {
  id: string;
  email: string;
  normalized_email: string;
  full_name: string;
  password_hash: string | null;
  role: Role;
  status: UserStatus;
  invited_by_user_id: string | null;
  activated_at: string | null;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export type Viewer = Pick<
  User,
  "id" | "email" | "full_name" | "role" | "status"
>;

export interface Source {
  id: string;
  key: string;
  name: string;
  official_base_url: string | null;
  country_code: string | null;
  enabled: number;
  schedule_minutes: number;
  last_success_at: string | null;
  last_attempt_at: string | null;
}

export interface Opportunity {
  deadline_passed: number;
  id: string;
  title: string;
  summary: string;
  organization_id: string | null;
  organization_name: string | null;
  procurement_type: string | null;
  country_code: string | null;
  region: string | null;
  published_at: string | null;
  deadline_at: string | null;
  budget_min_minor: number | null;
  budget_max_minor: number | null;
  currency_code: string | null;
  relevance_status: Relevance;
  publication_status: string;
  preferred_listing_id: string | null;
  display_listing_id: string | null;
  first_seen_at: string;
  last_seen_at: string;
  stage: Stage;
  priority: "low" | "normal" | "high";
  assigned_to_user_id: string | null;
  assigned_name: string | null;
  next_action_at: string | null;
  decision_reason: string | null;
  bookmarked: number;
  source_names: string | null;
  category_names: string | null;
}

export interface Listing {
  id: string;
  opportunity_id: string;
  source_id: string;
  source_name: string;
  external_id: string;
  canonical_url: string | null;
  reference_number: string | null;
  current_version_number: number;
  availability_status: string;
  last_seen_at: string;
}

export interface ListingVersion {
  id: string;
  source_listing_id: string;
  version_number: number;
  title: string;
  description_text: string;
  organization_name: string;
  eligibility_text: string | null;
  submission_instructions: string | null;
  deadline_at: string | null;
  deadline_raw: string | null;
  published_date_raw: string | null;
  source_timezone: string | null;
  budget_raw: string | null;
  budget_min_minor: number | null;
  budget_max_minor: number | null;
  currency_code: string | null;
  source_status_raw: string | null;
  raw_payload_json: string;
  normalized_payload_json: string;
  content_fingerprint: string;
  changed_fields_json: string;
  captured_at: string;
}
