-- v1.565.0: a live demo ends on its own 2 hours after its meeting's scheduled
-- end (demo_run_auto_end). An automatic end counts at most the meeting's
-- length as presented: run_presented_seconds holds that figure (null when the
-- presenter ended the run, so the clock is the answer). run_auto_end_reason
-- says which limit ended it: 'paused' or 'overran'.
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "run_presented_seconds" integer;
--> statement-breakpoint
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "run_auto_end_reason" text;
--> statement-breakpoint
-- Runs ended before this release were all ended by the pause limit.
UPDATE "demos" SET "run_auto_end_reason" = 'paused'
WHERE "run_auto_ended" = true AND "run_auto_end_reason" IS NULL;
