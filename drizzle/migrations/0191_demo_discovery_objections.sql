-- v1.486.0: two more kinds of demo content, each a product's ordered list
-- (Admin → Demo Content). Discovery questions are asked before or during a
-- demo; each answer says what it means for the demo. Objections pair a
-- question a buyer raises with the answer to give.
CREATE TABLE IF NOT EXISTS "demo_discovery_questions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  "position" integer NOT NULL,
  "question" text NOT NULL,
  "hint" text DEFAULT '' NOT NULL,
  "options" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "updated_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "demo_discovery_questions_product_idx" ON "demo_discovery_questions" ("product_id", "position");
CREATE TABLE IF NOT EXISTS "demo_objections" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  "position" integer NOT NULL,
  "question" text NOT NULL,
  "answer" text NOT NULL,
  "updated_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "demo_objections_product_idx" ON "demo_objections" ("product_id", "position");
