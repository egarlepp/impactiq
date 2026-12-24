-- v1.618.0: the AI review of a lost deal, one per team and Opportunity.
CREATE TABLE IF NOT EXISTS "closed_lost_ai_reviews" (
  "team_id" uuid NOT NULL REFERENCES "teams"("id") ON DELETE CASCADE,
  "crm_opp_id" text NOT NULL,
  "points" jsonb NOT NULL,
  "sources_hash" text NOT NULL,
  "model" text,
  "written_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "written_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("team_id", "crm_opp_id")
);
