-- v1.485.0: demo steps (Admin → Demo Content → Demo Steps). The steps of one
-- product's demo, in order: what to say, what to do on screen, the points to
-- land and a question to check in with. The plan builder (src/shared/demoPlan.ts)
-- picks from them to fit a meeting.
CREATE TABLE IF NOT EXISTS "demo_steps" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  "position" integer NOT NULL,
  "title" text NOT NULL,
  "duration_minutes" integer NOT NULL,
  "optional" boolean DEFAULT false NOT NULL,
  "role" text DEFAULT 'core' NOT NULL,
  "talk_track" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "do_steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "key_points" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "why" text DEFAULT '' NOT NULL,
  "check_in" text DEFAULT '' NOT NULL,
  "icon" text,
  "icon_color" text,
  "updated_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "demo_steps_duration_ck" CHECK ("duration_minutes" BETWEEN 0 AND 120),
  CONSTRAINT "demo_steps_role_ck" CHECK ("role" IN ('opening', 'core', 'closing'))
);
CREATE INDEX IF NOT EXISTS "demo_steps_product_idx" ON "demo_steps" ("product_id", "position");
