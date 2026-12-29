-- v1.638.0: Playbooks → Before You Share. The checklist the Green room shows after Start Demo,
-- before the presenter shares their screen. Scoped and approved like pains.
CREATE TABLE IF NOT EXISTS "demo_prep_steps" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "key" text,
  "label" text,
  "position" integer DEFAULT 0 NOT NULL,
  "all_products" boolean DEFAULT true NOT NULL,
  "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "approved_at" timestamp with time zone DEFAULT now(),
  "approved_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "updated_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "demo_prep_steps_key_idx" ON "demo_prep_steps" ("key");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "demo_prep_step_products" (
  "step_id" uuid NOT NULL REFERENCES "demo_prep_steps"("id") ON DELETE CASCADE,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  PRIMARY KEY ("step_id", "product_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "demo_prep_step_products_product_idx" ON "demo_prep_step_products" ("product_id");
--> statement-breakpoint
-- The base steps (BASE_PREP_STEPS in src/shared/demoPrepSteps.ts; keep in step, demoPrepSteps.test.ts
-- checks it). Approved, for every demo, no label: the text comes from demos.prep_step.<key>.
INSERT INTO "demo_prep_steps" ("key", "position")
VALUES
  ('notifications', 0),
  ('windows', 1),
  ('product', 2)
ON CONFLICT ("key") DO NOTHING;
