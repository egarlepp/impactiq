-- Demos (v1.500.0): a demo can sit on an Outlook meeting the presenter picked,
-- or on a calendar block ImpactIQ made for it. The block is ImpactIQ's own,
-- so it is the only one a change to the demo moves or removes.
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "outlook_block" boolean DEFAULT false NOT NULL;
