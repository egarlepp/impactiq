-- v1.542.0: a demo whose activity is deleted keeps the activity's Account and Opportunity (or
-- Deal) as its own record, remembers the deleted activity's title and start, and is unlinked
-- from it, so Plan a Demo can ask for a new activity (services/demos/detachActivity.ts).
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "deleted_activity_title" text;
--> statement-breakpoint
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "deleted_activity_start" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "activity_deleted_at" timestamp with time zone;
--> statement-breakpoint
-- Demos already pointing at a deleted (archived) activity get the same treatment now.
UPDATE "demos" AS d SET
  "crm_what_type" = a."crm_what_type"::text,
  "crm_what_id" = a."crm_what_id",
  "crm_what_name" = a."crm_what_name",
  "crm_account_name" = a."crm_account_name",
  "crm_sales_stage" = CASE WHEN a."crm_what_type"::text = 'Opportunity' THEN a."sales_stage" END,
  "crm_forecast_category" = CASE WHEN a."crm_what_type"::text = 'Opportunity' THEN a."forecast_category" END,
  "crm_amount" = CASE WHEN a."crm_what_type"::text = 'Opportunity' THEN a."opp_amount" END,
  "crm_close_date" = CASE WHEN a."crm_what_type"::text = 'Opportunity' THEN COALESCE(a."crm_opp_close_date", a."opp_close_date") END,
  "crm_owner_name" = CASE WHEN a."crm_what_type"::text = 'Opportunity' THEN a."crm_opp_owner_name" END,
  "deleted_activity_title" = CASE WHEN a."is_private_meeting" THEN NULL ELSE a."title" END,
  "deleted_activity_start" = a."start_datetime",
  "activity_deleted_at" = a."updated_at",
  "activity_id" = NULL
FROM "activities" AS a
WHERE a."id" = d."activity_id" AND a."is_archived" = true;
