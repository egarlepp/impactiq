-- v1.492.0: a planned demo (Demos page, docs/demos.md phase 3). One row per
-- demo a person plans: who it is for, the products it covers (demo_products,
-- in the order chosen), how long the meeting is, who is on the call and the
-- pain it is aimed at. The plan itself is not stored: it is built from the
-- products' current steps each time the demo is opened. The pain's label and
-- the roles are kept as text so a later edit or delete under Admin → Demo
-- Content never blanks what the presenter picked.
CREATE TABLE IF NOT EXISTS "demos" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "team_id" uuid NOT NULL REFERENCES "teams"("id") ON DELETE CASCADE,
  "activity_id" uuid REFERENCES "activities"("id") ON DELETE SET NULL,
  "outlook_event_id" text,
  "title" text NOT NULL,
  "status" text DEFAULT 'planned' NOT NULL,
  "scheduled_start" timestamp with time zone,
  "meeting_minutes" integer,
  "pain_id" uuid REFERENCES "demo_pains"("id") ON DELETE SET NULL,
  "pain_label" text,
  "roles" text[] DEFAULT '{}' NOT NULL,
  "expected_outcomes" text[] DEFAULT '{}' NOT NULL,
  "expected_outcome_other" text DEFAULT '' NOT NULL,
  "notes" text DEFAULT '' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "demos_status_check" CHECK ("status" IN ('planned', 'in_progress', 'completed', 'abandoned')),
  CONSTRAINT "demos_meeting_minutes_check" CHECK ("meeting_minutes" IS NULL OR "meeting_minutes" BETWEEN 10 AND 480)
);
CREATE INDEX IF NOT EXISTS "demos_user_idx" ON "demos" ("user_id", "created_at");
CREATE INDEX IF NOT EXISTS "demos_team_idx" ON "demos" ("team_id", "created_at");
CREATE TABLE IF NOT EXISTS "demo_products" (
  "demo_id" uuid NOT NULL REFERENCES "demos"("id") ON DELETE CASCADE,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  "position" integer NOT NULL,
  PRIMARY KEY ("demo_id", "product_id")
);
CREATE INDEX IF NOT EXISTS "demo_products_product_idx" ON "demo_products" ("product_id");
-- The Demos page (Role Management key "demos"): granted to every role, like
-- My Notes. It only shows while Demos is switched on.
INSERT INTO role_permissions (role, page_key, has_access) VALUES
  ('contributor', 'demos', true),
  ('leader',      'demos', true),
  ('team_admin',  'demos', true)
ON CONFLICT (role, page_key) DO NOTHING;
