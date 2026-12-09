-- v1.574.0: crm_opportunity_coverage.is_won, so the Activities page's Impacted ACV tiles count Closed Won deals
-- only and show Closed Lost on its own line (src/shared/stageOutcomes.ts).
ALTER TABLE "crm_opportunity_coverage" ADD COLUMN IF NOT EXISTS "is_won" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- Best guess until the next refresh: a closed deal some activity already knows is won.
UPDATE "crm_opportunity_coverage" c SET "is_won" = true
WHERE c."is_closed" = true AND EXISTS (
  SELECT 1 FROM "activities" a WHERE a."crm_what_id" = c."opp_id" AND a."crm_is_won" = true
);
--> statement-breakpoint
-- The Salesforce refresh only re-reads deals changed since its watermark; drop it so the next run reads every deal
-- again and fills is_won from the CRM.
DELETE FROM "crm_snapshot_state" WHERE "key" = 'opp_coverage';
