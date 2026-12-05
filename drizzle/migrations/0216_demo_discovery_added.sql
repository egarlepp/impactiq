-- v1.536.0: Plan a Demo can add user-created discovery questions to a demo, and
-- a demo keeps the text of every question it answered.
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "discovery_added" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "discovery_questions" jsonb DEFAULT '{}'::jsonb NOT NULL;
