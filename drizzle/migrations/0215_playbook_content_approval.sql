-- Playbooks (v1.535.0): who added each piece of demo content and whether it is approved.
-- Everything already there counts as approved; only the Playbooks routes store an unapproved item.
ALTER TABLE "demo_steps" ADD COLUMN IF NOT EXISTS "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "demo_steps" ADD COLUMN IF NOT EXISTS "approved_at" timestamp with time zone DEFAULT now();
ALTER TABLE "demo_steps" ADD COLUMN IF NOT EXISTS "approved_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "demo_discovery_questions" ADD COLUMN IF NOT EXISTS "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "demo_discovery_questions" ADD COLUMN IF NOT EXISTS "approved_at" timestamp with time zone DEFAULT now();
ALTER TABLE "demo_discovery_questions" ADD COLUMN IF NOT EXISTS "approved_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "demo_objections" ADD COLUMN IF NOT EXISTS "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "demo_objections" ADD COLUMN IF NOT EXISTS "approved_at" timestamp with time zone DEFAULT now();
ALTER TABLE "demo_objections" ADD COLUMN IF NOT EXISTS "approved_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "demo_competitor_cards" ADD COLUMN IF NOT EXISTS "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "demo_competitor_cards" ADD COLUMN IF NOT EXISTS "approved_at" timestamp with time zone DEFAULT now();
ALTER TABLE "demo_competitor_cards" ADD COLUMN IF NOT EXISTS "approved_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "demo_rescue_answers" ADD COLUMN IF NOT EXISTS "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "demo_rescue_answers" ADD COLUMN IF NOT EXISTS "approved_at" timestamp with time zone DEFAULT now();
ALTER TABLE "demo_rescue_answers" ADD COLUMN IF NOT EXISTS "approved_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "demo_roles" ADD COLUMN IF NOT EXISTS "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "demo_roles" ADD COLUMN IF NOT EXISTS "approved_at" timestamp with time zone DEFAULT now();
ALTER TABLE "demo_roles" ADD COLUMN IF NOT EXISTS "approved_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "demo_pains" ADD COLUMN IF NOT EXISTS "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "demo_pains" ADD COLUMN IF NOT EXISTS "approved_at" timestamp with time zone DEFAULT now();
ALTER TABLE "demo_pains" ADD COLUMN IF NOT EXISTS "approved_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
-- Leaders and Team Admins approve content, so they get the Playbooks page by default.
-- An App Admin can still take it away in Role Management.
INSERT INTO "role_permissions" ("role", "page_key", "has_access") VALUES ('leader', 'playbooks', true), ('team_admin', 'playbooks', true)
ON CONFLICT ("role", "page_key") DO UPDATE SET "has_access" = true;
