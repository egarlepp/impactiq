-- Demos, phase 4 (v1.503.0): running a demo. A demo keeps when its run started
-- and ended, how long it was paused, and where the presenter is in it
-- (run_state: the step they are on, seconds spent on each step, the steps they
-- skipped, a note per step and the competitors that came up).
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "run_started_at" timestamptz;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "run_ended_at" timestamptz;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "run_paused_at" timestamptz;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "run_paused_seconds" integer NOT NULL DEFAULT 0;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "run_pause_count" integer NOT NULL DEFAULT 0;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "run_state" jsonb NOT NULL DEFAULT '{}'::jsonb;
