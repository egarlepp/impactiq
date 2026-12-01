-- Demos round three (v1.498.0): a demo remembers the Demo Template its plan
-- was started from, and that template's name, so its cards can show it.
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "template_id" uuid REFERENCES "demo_templates"("id") ON DELETE SET NULL;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "template_name" text;
