-- Demo AI assessment (v1.497.0): one per demo. The coaching its presenter
-- reads, the rubric results leaders see, and the leader's overall score.
-- The transcript is never stored.
CREATE TABLE IF NOT EXISTS "demo_assessments" (
  "demo_id" uuid PRIMARY KEY REFERENCES "demos"("id") ON DELETE CASCADE,
  "team_id" uuid REFERENCES "teams"("id") ON DELETE SET NULL,
  "source" text NOT NULL,
  "source_name" text,
  "source_chars" integer NOT NULL DEFAULT 0,
  "truncated" boolean NOT NULL DEFAULT false,
  "analysis" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "rubrics" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "provider_id" uuid REFERENCES "ai_providers"("id") ON DELETE SET NULL,
  "model" text,
  "run_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "run_at" timestamp with time zone NOT NULL DEFAULT now(),
  "leader_score" integer,
  "leader_note" text NOT NULL DEFAULT '',
  "leader_scored_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "leader_scored_at" timestamp with time zone,
  CONSTRAINT "demo_assessments_source_chk" CHECK ("source" IN ('upload', 'calls')),
  CONSTRAINT "demo_assessments_leader_score_chk" CHECK ("leader_score" IS NULL OR "leader_score" BETWEEN 1 AND 5)
);
CREATE INDEX IF NOT EXISTS "demo_assessments_team_idx" ON "demo_assessments" ("team_id");
