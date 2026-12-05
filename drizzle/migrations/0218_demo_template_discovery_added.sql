-- v1.538.0: a Demo Template keeps the questions a person added to the demo it was saved from
-- (the ids of questions still waiting for approval), like demos.discovery_added.
ALTER TABLE "demo_templates" ADD COLUMN IF NOT EXISTS "discovery_added" jsonb DEFAULT '[]'::jsonb NOT NULL;
