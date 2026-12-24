-- v1.619.0: what each call on a deal covered of the team's discovery checklist.
CREATE TABLE IF NOT EXISTS "deal_discovery_reads" (
  "team_id" uuid NOT NULL REFERENCES "teams"("id") ON DELETE CASCADE,
  "crm_opp_id" text NOT NULL,
  "gong_call_id" text NOT NULL REFERENCES "gong_calls"("id") ON DELETE CASCADE,
  "has_transcript" boolean NOT NULL,
  "items" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "read_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "read_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("team_id", "crm_opp_id", "gong_call_id")
);
