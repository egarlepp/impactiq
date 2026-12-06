-- v1.543.0: Playbooks → Open-Ended Questions, Value Statements and Stories.
-- Three libraries a demo script draws on, scoped and approved like pains.
CREATE TABLE IF NOT EXISTS "demo_open_questions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "question" text NOT NULL,
  "group_label" text DEFAULT '' NOT NULL,
  "all_products" boolean DEFAULT true NOT NULL,
  "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "approved_at" timestamp with time zone DEFAULT now(),
  "approved_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "updated_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "demo_open_question_products" (
  "question_id" uuid NOT NULL REFERENCES "demo_open_questions"("id") ON DELETE CASCADE,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  PRIMARY KEY ("question_id", "product_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "demo_open_question_products_product_idx" ON "demo_open_question_products" ("product_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "demo_value_statements" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "statement" text NOT NULL,
  "kind" text DEFAULT 'business' NOT NULL,
  "all_products" boolean DEFAULT true NOT NULL,
  "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "approved_at" timestamp with time zone DEFAULT now(),
  "approved_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "updated_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "demo_value_statement_products" (
  "value_id" uuid NOT NULL REFERENCES "demo_value_statements"("id") ON DELETE CASCADE,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  PRIMARY KEY ("value_id", "product_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "demo_value_statement_products_product_idx" ON "demo_value_statement_products" ("product_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "demo_value_statement_links" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "value_id" uuid NOT NULL REFERENCES "demo_value_statements"("id") ON DELETE CASCADE,
  "pain_id" uuid REFERENCES "demo_pains"("id") ON DELETE CASCADE,
  "outcome_id" uuid REFERENCES "demo_outcomes"("id") ON DELETE CASCADE,
  "outcome_key" text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "demo_value_statement_links_value_idx" ON "demo_value_statement_links" ("value_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "demo_stories" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "title" text NOT NULL,
  "customer_profile" text DEFAULT '' NOT NULL,
  "situation" text DEFAULT '' NOT NULL,
  "approach" text DEFAULT '' NOT NULL,
  "result" text DEFAULT '' NOT NULL,
  "all_products" boolean DEFAULT true NOT NULL,
  "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "approved_at" timestamp with time zone DEFAULT now(),
  "approved_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "updated_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "demo_story_products" (
  "story_id" uuid NOT NULL REFERENCES "demo_stories"("id") ON DELETE CASCADE,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  PRIMARY KEY ("story_id", "product_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "demo_story_products_product_idx" ON "demo_story_products" ("product_id");
