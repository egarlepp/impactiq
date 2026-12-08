-- v1.570.0: a demo's script (Plan a Demo → Deliver The Demo): the use cases
-- picked for this demo, in the order shown, each with the steps left out
-- ([{ "useCaseId": uuid, "skipStepIds": [uuid] }], src/shared/demoScript.ts).
-- Empty means none picked: the demo runs every approved use case, as before.
-- A Demo Template keeps the script of the demo it was saved from.
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "script" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "demo_templates" ADD COLUMN IF NOT EXISTS "script" jsonb DEFAULT '[]'::jsonb NOT NULL;
