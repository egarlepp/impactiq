-- v1.493.0: an activity type can be marked as a demo type (Admin → Activity
-- Types, "This is a demo type"). Activities of such a type get the Plan a Demo
-- / Start a Demo / Review demo button (docs/demos.md, phase 3). The seeded
-- "Demo" type starts marked, once; after that only the checkbox decides, never
-- the type's name.
ALTER TABLE "team_activity_types" ADD COLUMN IF NOT EXISTS "is_demo_type" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "team_activity_types" SET "is_demo_type" = true WHERE lower("name") = 'demo';
--> statement-breakpoint
-- One demo per activity: the button on an activity opens its demo.
CREATE UNIQUE INDEX IF NOT EXISTS "demos_activity_id_unique" ON "demos" ("activity_id") WHERE "activity_id" IS NOT NULL;
--> statement-breakpoint
-- My Notes notes attached to a demo as prep material, in the order attached.
-- Only the demo's owner attaches their own notes; a note deleted from My Notes
-- leaves the demo with it.
CREATE TABLE IF NOT EXISTS "demo_notes" (
  "demo_id" uuid NOT NULL REFERENCES "demos"("id") ON DELETE CASCADE,
  "note_id" uuid NOT NULL REFERENCES "activity_notes"("id") ON DELETE CASCADE,
  "position" integer NOT NULL,
  PRIMARY KEY ("demo_id", "note_id")
);
