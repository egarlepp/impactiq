-- Orphaned Demos (v1.549.0): a demo on an Opportunity (or HubSpot Deal) whose
-- Account (Company) was deleted. The nightly deleted-record check also checks
-- that Account: the demo's linked activity's, else the one the demo keeps.
ALTER TABLE demos ADD COLUMN IF NOT EXISTS crm_account_id text;
--> statement-breakpoint
ALTER TABLE demos ADD COLUMN IF NOT EXISTS crm_account_deleted boolean NOT NULL DEFAULT false;
