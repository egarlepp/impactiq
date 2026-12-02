-- Demos: the Subtype of the demo (v1.501.0). A demo keeps the id of the
-- Subtype picked on Plan a Demo and its name as it was then, the same way an
-- activity does. A Demo Template keeps only the name, since a template can be
-- used by several teams and each team has its own Subtype rows.
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "subtype_id" uuid REFERENCES "team_activity_type_subtypes"("id") ON DELETE SET NULL;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "subtype_name" text;
ALTER TABLE "demo_templates" ADD COLUMN IF NOT EXISTS "subtype_name" text;
