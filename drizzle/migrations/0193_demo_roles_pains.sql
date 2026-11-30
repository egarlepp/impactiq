-- v1.488.0: demo roles (who is on the call, grouped under a heading such as
-- Security or IT) and pains (the problem a demo is aimed at). Both are picked
-- when planning a demo. A pain is for every product (all_products) or for the
-- products linked in demo_pain_products; as with Rescue Me answers, deleting a
-- product never widens a pain to every product.
CREATE TABLE IF NOT EXISTS "demo_roles" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "label" text NOT NULL,
  "group_label" text DEFAULT '' NOT NULL,
  "updated_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "demo_pains" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "label" text NOT NULL,
  "all_products" boolean DEFAULT true NOT NULL,
  "updated_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "demo_pain_products" (
  "pain_id" uuid NOT NULL REFERENCES "demo_pains"("id") ON DELETE CASCADE,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  PRIMARY KEY ("pain_id", "product_id")
);
CREATE INDEX IF NOT EXISTS "demo_pain_products_product_idx" ON "demo_pain_products" ("product_id");
