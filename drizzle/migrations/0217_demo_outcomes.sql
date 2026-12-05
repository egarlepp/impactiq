-- v1.537.0: Playbooks → Outcomes. Outcomes a team adds beyond the built-in list,
-- scoped and approved like pains. A demo and a Demo Template keep the ones picked
-- with their wording.
CREATE TABLE IF NOT EXISTS "demo_outcomes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "label" text NOT NULL,
  "all_products" boolean DEFAULT true NOT NULL,
  "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "approved_at" timestamp with time zone DEFAULT now(),
  "approved_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "updated_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "demo_outcome_products" (
  "outcome_id" uuid NOT NULL REFERENCES "demo_outcomes"("id") ON DELETE CASCADE,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  PRIMARY KEY ("outcome_id", "product_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "demo_outcome_products_product_idx" ON "demo_outcome_products" ("product_id");
--> statement-breakpoint
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "custom_outcomes" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "demo_templates" ADD COLUMN IF NOT EXISTS "custom_outcomes" jsonb DEFAULT '[]'::jsonb NOT NULL;
