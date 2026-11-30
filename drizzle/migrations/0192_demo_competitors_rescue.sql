-- v1.487.0: competitor cards (a product's ordered list: one card per
-- competitor, with the points to make against it) and Rescue Me answers
-- (ready answers to questions that come up mid-demo, found by keyword; an
-- answer is for every product (all_products) or for the products linked in
-- demo_rescue_answer_products. Deleting a product never widens an answer to
-- every product: an answer left with no product is simply not offered).
CREATE TABLE IF NOT EXISTS "demo_competitor_cards" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  "position" integer NOT NULL,
  "competitor" text NOT NULL,
  "points" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "updated_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "demo_competitor_cards_product_idx" ON "demo_competitor_cards" ("product_id", "position");
CREATE TABLE IF NOT EXISTS "demo_rescue_answers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "question" text NOT NULL,
  "answer" text NOT NULL,
  "keywords" text[] DEFAULT '{}'::text[] NOT NULL,
  "all_products" boolean DEFAULT true NOT NULL,
  "updated_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "demo_rescue_answer_products" (
  "answer_id" uuid NOT NULL REFERENCES "demo_rescue_answers"("id") ON DELETE CASCADE,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  PRIMARY KEY ("answer_id", "product_id")
);
CREATE INDEX IF NOT EXISTS "demo_rescue_answer_products_product_idx" ON "demo_rescue_answer_products" ("product_id");
