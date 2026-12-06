-- v1.546.0: Use Cases (src/shared/demoUseCases.ts). A product's demo told goal first; its steps
-- point at the use case they show. Every product that already has steps gets one use case
-- holding them, so nothing changes in a demo until someone splits it up.
CREATE TABLE IF NOT EXISTS "demo_use_cases" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  "position" integer NOT NULL,
  "title" text NOT NULL,
  "goal" text DEFAULT '' NOT NULL,
  "success_signal" text DEFAULT '' NOT NULL,
  "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "approved_at" timestamp with time zone DEFAULT now(),
  "approved_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "updated_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "demo_use_cases_product_idx" ON "demo_use_cases" ("product_id", "position");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "demo_use_case_links" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "use_case_id" uuid NOT NULL REFERENCES "demo_use_cases"("id") ON DELETE CASCADE,
  "position" integer DEFAULT 0 NOT NULL,
  "outcome_id" uuid REFERENCES "demo_outcomes"("id") ON DELETE CASCADE,
  "outcome_key" text,
  "value_id" uuid REFERENCES "demo_value_statements"("id") ON DELETE CASCADE,
  "story_id" uuid REFERENCES "demo_stories"("id") ON DELETE CASCADE,
  "question_id" uuid REFERENCES "demo_open_questions"("id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "demo_use_case_links_use_case_idx" ON "demo_use_case_links" ("use_case_id");
--> statement-breakpoint
ALTER TABLE "demo_steps" ADD COLUMN IF NOT EXISTS "use_case_id" uuid REFERENCES "demo_use_cases"("id") ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "demo_steps_use_case_idx" ON "demo_steps" ("use_case_id");
--> statement-breakpoint
INSERT INTO "demo_use_cases" ("product_id", "position", "title")
SELECT DISTINCT s."product_id", 0, 'Main demo'
FROM "demo_steps" s
WHERE NOT EXISTS (SELECT 1 FROM "demo_use_cases" u WHERE u."product_id" = s."product_id");
--> statement-breakpoint
UPDATE "demo_steps" s SET "use_case_id" = u."id"
FROM "demo_use_cases" u
WHERE u."product_id" = s."product_id" AND u."position" = 0 AND s."use_case_id" IS NULL;
