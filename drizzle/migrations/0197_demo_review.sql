-- Demos page layout (v1.495.0): what came of a demo, written by its owner
-- after the meeting, and the follow-ups it left.
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "outcome" text;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "outcome_summary" text NOT NULL DEFAULT '';
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "next_step" text NOT NULL DEFAULT '';
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "follow_ups" jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "reviewed_at" timestamp with time zone;
