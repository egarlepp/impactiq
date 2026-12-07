-- v1.558.0: mark a demo run ended by the pause limit (demo_run_auto_end) and
-- keep the real pause. Before this, the job ended the run at the moment it was
-- paused and the paused hours were not counted, so the Review showed 0:00.
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "run_auto_ended" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
-- Runs the v1.552.0 job already ended: still ended at their pause (run_ended_at
-- equals the audit row's pausedAt), so move the end to the limit (6 hours on)
-- and count those hours as paused. A run reset or run again since no longer
-- matches and is left alone.
UPDATE "demos" d
SET "run_auto_ended" = true,
    "run_ended_at" = d."run_ended_at" + interval '6 hours',
    "run_paused_seconds" = d."run_paused_seconds" + 21600
FROM "audit_events" a
WHERE a."action" = 'demo.run.auto_ended'
  AND a."target_type" = 'demo'
  AND a."target_id" = d."id"::text
  AND d."run_auto_ended" = false
  AND d."run_ended_at" IS NOT NULL
  AND a."meta" ->> 'pausedAt' IS NOT NULL
  AND d."run_ended_at" = (a."meta" ->> 'pausedAt')::timestamptz;
