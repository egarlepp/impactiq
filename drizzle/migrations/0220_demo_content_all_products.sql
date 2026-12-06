-- v1.541.0: demo content that is for every product, and open discovery questions.
-- product_id null = All products (discovery questions, objections, competitor cards).
ALTER TABLE "demo_discovery_questions" ALTER COLUMN "product_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "demo_objections" ALTER COLUMN "product_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "demo_competitor_cards" ALTER COLUMN "product_id" DROP NOT NULL;
--> statement-breakpoint
-- A question is 'choice' (answers to pick from, asked in Quick discovery) or 'open'
-- (asked aloud, no answers kept); group_label is an optional heading it is listed under.
ALTER TABLE "demo_discovery_questions" ADD COLUMN IF NOT EXISTS "kind" text DEFAULT 'choice' NOT NULL;
--> statement-breakpoint
ALTER TABLE "demo_discovery_questions" ADD COLUMN IF NOT EXISTS "group_label" text DEFAULT '' NOT NULL;
