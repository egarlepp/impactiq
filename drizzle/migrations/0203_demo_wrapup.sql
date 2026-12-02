-- Demos, phase 4 (v1.507.0): the wrap-up into the activity. A demo keeps when
-- its owner last added the wrap-up to the linked activity and the text that
-- was added, so adding it again replaces that text instead of repeating it.
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "wrapup_at" timestamptz;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "wrapup_text" text NOT NULL DEFAULT '';
