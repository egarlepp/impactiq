-- v1.580.0: Playbooks → After The Demo. One table for the lists a demo's review picks from:
-- Technical Assessment, Technical Sentiment, Next Steps (page What Came of It) and Follow-Ups,
-- told apart by "kind". Scoped and approved like pains.
CREATE TABLE IF NOT EXISTS "demo_review_choices" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "kind" text NOT NULL,
  "key" text,
  "label" text,
  "icon" text,
  "icon_color" text,
  "category" text,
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
CREATE INDEX IF NOT EXISTS "demo_review_choices_kind_idx" ON "demo_review_choices" ("kind", "position");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "demo_review_choices_key_idx" ON "demo_review_choices" ("kind", "key");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "demo_review_choice_products" (
  "choice_id" uuid NOT NULL REFERENCES "demo_review_choices"("id") ON DELETE CASCADE,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  PRIMARY KEY ("choice_id", "product_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "demo_review_choice_products_product_idx" ON "demo_review_choice_products" ("product_id");
--> statement-breakpoint
-- The base items (BASE_REVIEW_CHOICES in src/shared/demoReviewChoices.ts; keep in step,
-- demoReviewChoices.test.ts checks it). Approved, for every product, no label: the text comes
-- from the locale files (demos.review_choice.<key>).
INSERT INTO "demo_review_choices" ("kind", "key", "icon", "icon_color", "category", "position")
VALUES
  ('assessment', 'strong_fit', 'CircleCheckBig', '#059669', 'fit', 0),
  ('assessment', 'partial_fit', 'Wrench', '#d97706', 'partial', 1),
  ('assessment', 'gap_identified', 'TriangleAlert', '#ea580c', 'gap', 2),
  ('assessment', 'not_a_fit', 'CircleX', '#e11d48', 'not_fit', 3),
  ('sentiment', 'champion_engaged', 'HeartHandshake', '#059669', 'positive', 4),
  ('sentiment', 'neutral_passive', 'Meh', '#64748b', 'neutral', 5),
  ('sentiment', 'skeptical', 'MessageCircleQuestion', '#d97706', 'negative', 6),
  ('sentiment', 'hostile_blocked', 'Ban', '#e11d48', 'blocked', 7),
  ('next_step', 'deep_dive_demo', 'Presentation', NULL, NULL, 8),
  ('next_step', 'eval_requested', 'FlaskConical', '#7c3aed', NULL, 9),
  ('next_step', 'stalled', 'CirclePause', '#64748b', NULL, 10),
  ('next_step', 'proposal_pricing', 'FileText', NULL, NULL, 11),
  ('next_step', 'security_review', 'Lock', '#64748b', NULL, 12),
  ('next_step', 'reschedule', 'CalendarClock', '#0284c7', NULL, 13),
  ('follow_up', 'send_recording', 'Send', NULL, NULL, 14),
  ('follow_up', 'send_recap', 'Mail', NULL, NULL, 15),
  ('follow_up', 'share_pricing', 'Receipt', NULL, NULL, 16),
  ('follow_up', 'send_security_docs', 'BookOpen', NULL, NULL, 17)
ON CONFLICT ("kind", "key") DO NOTHING;
