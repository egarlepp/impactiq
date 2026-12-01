-- v1.494.0: Demo Templates (docs/demos.md). A template keeps what the Plan a
-- Demo form chooses (products in order, meeting length, who is on the call,
-- the pain, the expected outcome and prep notes) so a demo can start from it.
-- scope: 'personal' (owner_id set, only that person), 'team' (team_id set,
-- everyone on the team; its leaders manage it) or 'system' (every team; App
-- Admins manage it).
CREATE TABLE IF NOT EXISTS "demo_templates" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "scope" text NOT NULL,
  "owner_id" uuid REFERENCES "users"("id") ON DELETE CASCADE,
  "team_id" uuid REFERENCES "teams"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "description" text DEFAULT '' NOT NULL,
  "meeting_minutes" integer,
  "pain_id" uuid REFERENCES "demo_pains"("id") ON DELETE SET NULL,
  "roles" text[] DEFAULT '{}' NOT NULL,
  "expected_outcomes" text[] DEFAULT '{}' NOT NULL,
  "expected_outcome_other" text DEFAULT '' NOT NULL,
  "notes" text DEFAULT '' NOT NULL,
  "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "demo_templates_scope_check" CHECK (
    ("scope" = 'personal' AND "owner_id" IS NOT NULL AND "team_id" IS NULL)
    OR ("scope" = 'team' AND "team_id" IS NOT NULL AND "owner_id" IS NULL)
    OR ("scope" = 'system' AND "team_id" IS NULL AND "owner_id" IS NULL)
  )
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "demo_templates_owner_idx" ON "demo_templates" ("owner_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "demo_templates_team_idx" ON "demo_templates" ("team_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "demo_template_products" (
  "template_id" uuid NOT NULL REFERENCES "demo_templates"("id") ON DELETE CASCADE,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  "position" integer NOT NULL,
  PRIMARY KEY ("template_id", "product_id")
);
