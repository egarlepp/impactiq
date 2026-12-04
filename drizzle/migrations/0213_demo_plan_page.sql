-- Plan a Demo redesign (v1.530.0): Quick discovery answers, and the CRM
-- record a demo with no activity is for (a snapshot of the search result).
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "discovery_answers" jsonb DEFAULT '{}'::jsonb NOT NULL;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "crm_what_type" text;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "crm_what_id" text;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "crm_what_name" text;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "crm_account_name" text;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "crm_sales_stage" text;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "crm_forecast_category" text;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "crm_amount" numeric(14, 2);
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "crm_close_date" date;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "crm_owner_name" text;
