-- v1.574.0: Plan a Demo asks for a company and a deal on every demo. With no
-- CRM record picked, the deal can be typed (deal_name), or marked "No deal
-- yet" (no_deal) for an early prospect, a partner demo or a practice run.
-- The typed company is the demo's title, as before.
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "deal_name" text;
--> statement-breakpoint
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "no_deal" boolean DEFAULT false NOT NULL;
