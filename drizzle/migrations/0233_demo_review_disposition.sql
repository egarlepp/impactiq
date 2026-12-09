-- v1.582.0: a demo's review is a Disposition (completed | no_show | cancelled) plus Technical
-- Assessment, Technical Sentiment and Next Step picks from Playbooks → After The Demo, each kept
-- as a snapshot of the item. The old outcome and free-text next step go; nothing is converted
-- (ImpactIQ is not deployed anywhere yet).
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "disposition" text;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "review_assessment" jsonb;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "review_sentiment" jsonb;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "review_next_step" jsonb;
ALTER TABLE "demos" DROP COLUMN IF EXISTS "outcome";
ALTER TABLE "demos" DROP COLUMN IF EXISTS "next_step";
